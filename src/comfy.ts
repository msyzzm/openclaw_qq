import { promises as fs } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";

// ComfyUI scene-image generation for tavern RP sessions.
// Workflow template: ~/.openclaw/tavern/comfy-workflow.json (API-format graph).
// The scene prompt (written by the persona model) replaces the CLIPTextEncode
// texts; KSampler/FaceDetailer seeds are randomized per generation.

const TAVERN_DIR = path.join(process.env.HOME || homedir(), ".openclaw", "tavern");
export const COMFY_WORKFLOW_FILE = path.join(TAVERN_DIR, "comfy-workflow.json");

export const DEFAULT_COMFY_WORKFLOW = {
    "1": {
        "class_type": "PrimitiveBoolean",
        "inputs": {
            "value": true
        }
    },
    "2": {
        "class_type": "UNETLoader",
        "inputs": {
            "unet_name": "krea2_turbo_fp8_scaled.safetensors",
            "weight_dtype": "default"
        }
    },
    "3": {
        "class_type": "UNETLoader",
        "inputs": {
            "unet_name": "muse_krea2_v4_int8.safetensors",
            "weight_dtype": "default"
        }
    },
    "4": {
        "class_type": "ComfySwitchNode",
        "inputs": {
            "on_false": [
                "2",
                0
            ],
            "on_true": [
                "3",
                0
            ],
            "switch": [
                "1",
                0
            ]
        }
    },
    "5": {
        "class_type": "LoraLoaderModelOnly",
        "inputs": {
            "model": [
                "4",
                0
            ],
            "lora_name": "yuna_krea2_sickollie.safetensors",
            "strength_model": 0.8
        }
    },
    "6": {
        "class_type": "CLIPLoader",
        "inputs": {
            "clip_name": "qwen3vl_4b_fp8_scaled.safetensors",
            "type": "krea2",
            "device": "default"
        }
    },
    "7": {
        "class_type": "CLIPTextEncode",
        "_meta": {
            "title": "positive"
        },
        "inputs": {
            "clip": [
                "6",
                0
            ],
            "text": "yuna, a photo of her, close-up portrait in soft window light, plain grey backdrop, neutral expression, 85mm lens, shallow depth of field"
        }
    },
    "8": {
        "class_type": "ConditioningZeroOut",
        "inputs": {
            "conditioning": [
                "7",
                0
            ]
        }
    },
    "9": {
        "class_type": "EmptyLatentImage",
        "inputs": {
            "width": 1024,
            "height": 1536,
            "batch_size": 1
        }
    },
    "10": {
        "class_type": "KSampler",
        "inputs": {
            "model": [
                "5",
                0
            ],
            "positive": [
                "7",
                0
            ],
            "negative": [
                "8",
                0
            ],
            "latent_image": [
                "9",
                0
            ],
            "seed": 424242,
            "steps": 8,
            "cfg": 1.0,
            "sampler_name": "euler",
            "scheduler": "simple",
            "denoise": 1.0
        }
    },
    "11": {
        "class_type": "VAEDecode",
        "inputs": {
            "samples": [
                "10",
                0
            ],
            "vae": [
                "12",
                0
            ]
        }
    },
    "12": {
        "class_type": "VAELoader",
        "inputs": {
            "vae_name": "qwen_image_vae.safetensors"
        }
    },
    "13": {
        "class_type": "SaveImage",
        "inputs": {
            "images": [
                "11",
                0
            ],
            "filename_prefix": "yuna_switch"
        }
    }
} as Record<string, any>;

export async function ensureDefaultComfyWorkflow(): Promise<string> {
    try {
        await fs.access(COMFY_WORKFLOW_FILE);
    } catch {
        await fs.mkdir(TAVERN_DIR, { recursive: true });
        await fs.writeFile(COMFY_WORKFLOW_FILE, JSON.stringify(DEFAULT_COMFY_WORKFLOW, null, 2), "utf8");
    }
    return COMFY_WORKFLOW_FILE;
}

/** Extract `<scene>...</scene>` from a model reply. Returns cleaned text + prompt (null if absent). */
export function extractSceneDirective(text: string): { cleaned: string; scenePrompt: string | null } {
    // Match anywhere in the reply, not only at the end — the model sometimes
    // appends a short line after the tag.
    const match = /<scene>([\s\S]*?)<\/scene>/i.exec(text);
    if (!match || match.index === undefined) return { cleaned: text, scenePrompt: null };
    const prompt = match[1].trim();
    if (!prompt) return { cleaned: text, scenePrompt: null };
    const cleaned = `${text.slice(0, match.index)}${text.slice(match.index + match[0].length)}`.trimEnd();
    return { cleaned, scenePrompt: prompt };
}

function randomSeed(): number {
    return Math.floor(Math.random() * 2 ** 31);
}

interface ComfyOutputImage { filename: string; subfolder: string; type: string }

/** Run the workflow on ComfyUI with the scene prompt; returns the final image bytes. */
export async function generateComfySceneImage(
    baseUrl: string,
    scenePrompt: string,
    opts?: { timeoutMs?: number; triggerWord?: string },
): Promise<Buffer | null> {
    const base = baseUrl.replace(/\/+$/, "");
    const timeoutMs = opts?.timeoutMs ?? 240000;
    const trigger = (opts?.triggerWord || "yuna").trim() || "yuna";

    let workflow: Record<string, any>;
    try {
        await ensureDefaultComfyWorkflow();
        const raw = await fs.readFile(COMFY_WORKFLOW_FILE, "utf8");
        workflow = JSON.parse(raw);
    } catch (err) {
        console.warn(`[comfy] workflow template load failed: ${String(err)}`);
        return null;
    }

    // Replace the positive prompt text. The krea2 workflow keeps its negative as
    // ConditioningZeroOut (nothing to edit) and has a single CLIPTextEncode, so
    // every non-empty CLIPTextEncode gets the scene prompt. The LoRA trigger word
    // plus fixed solo/female tokens are enforced plugin-side and normalized to
    // appear exactly once.
    const prefixTags = ["1girl", "solo", "only one person in frame"];
    for (const nodeId of Object.keys(workflow)) {
        const node = workflow[nodeId];
        if (node?.class_type !== "CLIPTextEncode") continue;
        const current = String(node?.inputs?.text || "");
        if (!current.trim()) continue; // keep empty conditioning as-is
        let prompt = scenePrompt.trim();
        // Strip any trigger/prefix tokens the model wrote itself, then re-add once.
        prompt = prompt
            .replace(new RegExp(`^${trigger}\\s*,?\\s*`, "i"), "")
            .replace(new RegExp(`^(a photo of (her|the girl)\\s*,?\\s*)`, "i"), "");
        for (const tag of prefixTags) {
            prompt = prompt.replace(new RegExp(`\\b${tag}\\b\\s*,?\\s*`, "gi"), "");
        }
        node.inputs.text = `${trigger}, a photo of her, ${prefixTags.join(", ")}, ${prompt}`;
    }
    // Randomize seeds on sampler/detailer nodes.
    for (const nodeId of Object.keys(workflow)) {
        const node = workflow[nodeId];
        if (node && ["KSampler", "KSamplerAdvanced", "FaceDetailer"].includes(node.class_type) && node.inputs && "seed" in node.inputs) {
            node.inputs.seed = randomSeed();
        }
    }

    let promptId: string;
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        let resp: Response;
        try {
            resp = await fetch(`${base}/prompt`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ prompt: workflow, client_id: "openclaw-qq" }),
                signal: controller.signal,
            });
        } finally {
            clearTimeout(timer);
        }
        if (!resp.ok) {
            console.warn(`[comfy] /prompt HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
            return null;
        }
        const data = await resp.json() as { prompt_id?: string; error?: any };
        if (!data.prompt_id) {
            console.warn(`[comfy] /prompt rejected: ${JSON.stringify(data).slice(0, 300)}`);
            return null;
        }
        promptId = data.prompt_id;
    } catch (err) {
        console.warn(`[comfy] queue failed: ${String(err)}`);
        return null;
    }

    // Poll history until the prompt completes.
    const deadline = Date.now() + timeoutMs;
    let outputs: Record<string, any> | null = null;
    while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
            const resp = await fetch(`${base}/history/${promptId}`);
            if (!resp.ok) continue;
            const history = await resp.json() as Record<string, any>;
            const entry = history[promptId];
            if (!entry) continue;
            if (entry.status?.status_str === "error") {
                console.warn(`[comfy] prompt error: ${JSON.stringify(entry.status).slice(0, 300)}`);
                return null;
            }
            if (entry.outputs && Object.keys(entry.outputs).length > 0) {
                outputs = entry.outputs;
                break;
            }
        } catch {
            // transient — keep polling
        }
    }
    if (!outputs) {
        console.warn(`[comfy] timeout waiting for prompt ${promptId}`);
        return null;
    }

    // Collect output images; prefer the LAST SaveImage node (face-fixed output).
    const images: ComfyOutputImage[] = [];
    for (const nodeId of Object.keys(outputs).sort((a, b) => Number(a) - Number(b))) {
        const nodeOutput = outputs[nodeId];
        for (const img of Array.isArray(nodeOutput?.images) ? nodeOutput.images : []) {
            if (img?.type === "output" || img?.type === "temp") images.push(img);
        }
    }
    if (images.length === 0) {
        console.warn("[comfy] no images in outputs");
        return null;
    }
    const chosen = images[images.length - 1];
    try {
        const view = `${base}/view?filename=${encodeURIComponent(chosen.filename)}&subfolder=${encodeURIComponent(chosen.subfolder || "")}&type=${encodeURIComponent(chosen.type || "output")}`;
        const resp = await fetch(view);
        if (!resp.ok) {
            console.warn(`[comfy] /view HTTP ${resp.status}`);
            return null;
        }
        const buffer = Buffer.from(await resp.arrayBuffer());
        return buffer.length > 0 ? buffer : null;
    } catch (err) {
        console.warn(`[comfy] image fetch failed: ${String(err)}`);
        return null;
    }
}

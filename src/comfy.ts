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
        "class_type": "UNETLoader",
        "inputs": {
            "unet_name": "z_image_turbo_bf16.safetensors",
            "weight_dtype": "default"
        },
        "_meta": {
            "title": "Z-Image Turbo"
        }
    },
    "2": {
        "class_type": "LoraLoaderModelOnly",
        "inputs": {
            "lora_name": "yinmo_v31.safetensors",
            "strength_model": 0.4,
            "model": [
                "1",
                0
            ]
        },
        "_meta": {
            "title": "淫模 V3.1（0.4，动作/NSFW 解锁）"
        }
    },
    "3": {
        "class_type": "LoraLoaderModelOnly",
        "inputs": {
            "lora_name": "kn001.safetensors",
            "strength_model": 1.0,
            "model": [
                "2",
                0
            ]
        },
        "_meta": {
            "title": "人像 LoRA（1.0，脸和人物特征）"
        }
    },
    "4": {
        "class_type": "ModelSamplingAuraFlow",
        "inputs": {
            "shift": 3.0,
            "model": [
                "3",
                0
            ]
        },
        "_meta": {
            "title": "shift 3"
        }
    },
    "5": {
        "class_type": "CLIPLoader",
        "inputs": {
            "clip_name": "qwen_3_4b.safetensors",
            "type": "lumina2",
            "device": "default"
        },
        "_meta": {
            "title": "CLIP"
        }
    },
    "6": {
        "class_type": "CLIPTextEncode",
        "inputs": {
            "clip": [
                "5",
                0
            ],
            "text": "photo of kn001, xhsgirl, 1girl, solo, realistic, photorealistic, nude, looking at viewer, soft light"
        },
        "_meta": {
            "title": "正面（标签式，开头带触发词+xhsgirl）"
        }
    },
    "7": {
        "class_type": "CLIPTextEncode",
        "inputs": {
            "clip": [
                "5",
                0
            ],
            "text": ""
        },
        "_meta": {
            "title": "负面（cfg=1 无效，留空即可）"
        }
    },
    "8": {
        "class_type": "EmptySD3LatentImage",
        "inputs": {
            "width": 832,
            "height": 1216,
            "batch_size": 1
        },
        "_meta": {
            "title": "画布 832x1216"
        }
    },
    "9": {
        "class_type": "KSampler",
        "inputs": {
            "seed": 42,
            "steps": 8,
            "cfg": 1.0,
            "sampler_name": "euler",
            "scheduler": "simple",
            "denoise": 1.0,
            "model": [
                "4",
                0
            ],
            "positive": [
                "6",
                0
            ],
            "negative": [
                "7",
                0
            ],
            "latent_image": [
                "8",
                0
            ]
        },
        "_meta": {
            "title": "采样 8步 cfg1"
        }
    },
    "10": {
        "class_type": "VAEDecode",
        "inputs": {
            "samples": [
                "9",
                0
            ],
            "vae": [
                "20",
                0
            ]
        },
        "_meta": {
            "title": "解码"
        }
    },
    "11": {
        "class_type": "SaveImage",
        "inputs": {
            "filename_prefix": "yinmo_kn",
            "images": [
                "10",
                0
            ]
        },
        "_meta": {
            "title": "输出"
        }
    },
    "20": {
        "class_type": "VAELoader",
        "inputs": {
            "vae_name": "ae.safetensors"
        },
        "_meta": {
            "title": "VAE"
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
    const match = /<scene>([\s\S]*?)<\/scene>\s*$/i.exec(text.trim());
    if (!match) return { cleaned: text, scenePrompt: null };
    const prompt = match[1].trim();
    if (!prompt) return { cleaned: text.slice(0, match.index), scenePrompt: null };
    return { cleaned: text.slice(0, match.index).trimEnd(), scenePrompt: prompt };
}

function randomSeed(): number {
    return Math.floor(Math.random() * 2 ** 31);
}

interface ComfyOutputImage { filename: string; subfolder: string; type: string }

/** Run the workflow on ComfyUI with the scene prompt; returns the final image bytes. */
export async function generateComfySceneImage(
    baseUrl: string,
    scenePrompt: string,
    opts?: { timeoutMs?: number },
): Promise<Buffer | null> {
    const base = baseUrl.replace(/\/+$/, "");
    const timeoutMs = opts?.timeoutMs ?? 240000;

    let workflow: Record<string, any>;
    try {
        await ensureDefaultComfyWorkflow();
        const raw = await fs.readFile(COMFY_WORKFLOW_FILE, "utf8");
        workflow = JSON.parse(raw);
    } catch (err) {
        console.warn(`[comfy] workflow template load failed: ${String(err)}`);
        return null;
    }

    // Replace prompt texts: the positive CLIPTextEncode gets the scene prompt in
    // tag style; the negative conditioning (empty text in the 淫模mix workflow) is
    // left untouched — cfg=1 makes it ineffective and the template intentionally
    // leaves it empty. The fixed tag prefix (xhsgirl, 1girl, solo) is enforced
    // plugin-side right after the trigger word.
    for (const nodeId of Object.keys(workflow)) {
        const node = workflow[nodeId];
        if (node?.class_type !== "CLIPTextEncode") continue;
        const current = String(node?.inputs?.text || "");
        if (!current.trim()) continue; // keep empty conditioning as-is
        if (/close-up/i.test(current)) {
            node.inputs.text = current.includes("kn001") ? current : `photo of kn001, xhsgirl, 1girl, solo, portrait close-up on face`;
        } else {
            let prompt = /kn001/i.test(scenePrompt) ? scenePrompt : `photo of kn001, ${scenePrompt}`;
            // Normalize: strip whatever prefix tags the model already wrote right
            // after the trigger, then insert the fixed prefix exactly once.
            prompt = prompt
                .replace(/^photo of kn001,?\s*/i, "")
                .replace(/^((xhsgirl|1girl|solo|alone|only one person(?: in frame)?|no other people|beautiful young chinese woman),?\s*)+/i, "");
            node.inputs.text = `photo of kn001, xhsgirl, 1girl, solo, ${prompt}`;
        }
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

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
        "_meta": {
            "title": "Z-Image Turbo"
        },
        "inputs": {
            "unet_name": "z_image_turbo_bf16.safetensors",
            "weight_dtype": "default"
        }
    },
    "2": {
        "class_type": "LoraLoaderModelOnly",
        "_meta": {
            "title": "整图 LoRA（权重 0.8，低一点人体更稳）"
        },
        "inputs": {
            "model": [
                "1",
                0
            ],
            "lora_name": "kn001.safetensors",
            "strength_model": 0.8
        }
    },
    "3": {
        "class_type": "ModelSamplingAuraFlow",
        "inputs": {
            "model": [
                "2",
                0
            ],
            "shift": 3
        }
    },
    "17": {
        "class_type": "LoraLoaderModelOnly",
        "_meta": {
            "title": "修脸 LoRA（权重 1.0，两处要选同一个 LoRA）"
        },
        "inputs": {
            "model": [
                "1",
                0
            ],
            "lora_name": "kn001.safetensors",
            "strength_model": 1.0
        }
    },
    "18": {
        "class_type": "ModelSamplingAuraFlow",
        "inputs": {
            "model": [
                "17",
                0
            ],
            "shift": 3
        }
    },
    "4": {
        "class_type": "CLIPLoader",
        "inputs": {
            "clip_name": "qwen_3_4b.safetensors",
            "type": "lumina2",
            "device": "default"
        }
    },
    "5": {
        "class_type": "VAELoader",
        "inputs": {
            "vae_name": "ae.safetensors"
        }
    },
    "6": {
        "class_type": "CLIPTextEncode",
        "_meta": {
            "title": "整图 Prompt（开头写触发词）"
        },
        "inputs": {
            "clip": [
                "4",
                0
            ],
            "text": "photo of kn001, full body, standing on a city street, daylight, looking at the camera"
        }
    },
    "7": {
        "class_type": "ConditioningZeroOut",
        "inputs": {
            "conditioning": [
                "6",
                0
            ]
        }
    },
    "8": {
        "class_type": "EmptySD3LatentImage",
        "_meta": {
            "title": "尺寸"
        },
        "inputs": {
            "width": 832,
            "height": 1216,
            "batch_size": 1
        }
    },
    "9": {
        "class_type": "KSampler",
        "_meta": {
            "title": "采样（8 步 / CFG 1）"
        },
        "inputs": {
            "model": [
                "3",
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
            ],
            "seed": 0,
            "steps": 8,
            "cfg": 1,
            "sampler_name": "euler",
            "scheduler": "simple",
            "denoise": 1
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
                "5",
                0
            ]
        }
    },
    "11": {
        "class_type": "SaveImage",
        "_meta": {
            "title": "原图（未修脸）"
        },
        "inputs": {
            "images": [
                "10",
                0
            ],
            "filename_prefix": "fd_base"
        }
    },
    "12": {
        "class_type": "UltralyticsDetectorProvider",
        "inputs": {
            "model_name": "bbox/face_yolov8m.pt"
        }
    },
    "13": {
        "class_type": "CLIPTextEncode",
        "_meta": {
            "title": "修脸 Prompt（触发词 + close-up of face）"
        },
        "inputs": {
            "clip": [
                "4",
                0
            ],
            "text": "photo of kn001, close-up of face"
        }
    },
    "14": {
        "class_type": "ConditioningZeroOut",
        "inputs": {
            "conditioning": [
                "13",
                0
            ]
        }
    },
    "15": {
        "class_type": "FaceDetailer",
        "_meta": {
            "title": "修脸（denoise 0.65）"
        },
        "inputs": {
            "image": [
                "10",
                0
            ],
            "model": [
                "18",
                0
            ],
            "clip": [
                "4",
                0
            ],
            "vae": [
                "5",
                0
            ],
            "guide_size": 1024,
            "guide_size_for": true,
            "max_size": 1024,
            "seed": 0,
            "steps": 8,
            "cfg": 1,
            "sampler_name": "euler",
            "scheduler": "simple",
            "positive": [
                "13",
                0
            ],
            "negative": [
                "14",
                0
            ],
            "denoise": 0.65,
            "feather": 5,
            "noise_mask": true,
            "force_inpaint": true,
            "bbox_threshold": 0.5,
            "bbox_dilation": 10,
            "bbox_crop_factor": 3.0,
            "sam_detection_hint": "center-1",
            "sam_dilation": 0,
            "sam_threshold": 0.93,
            "sam_bbox_expansion": 0,
            "sam_mask_hint_threshold": 0.7,
            "sam_mask_hint_use_negative": "False",
            "drop_size": 10,
            "bbox_detector": [
                "12",
                0
            ],
            "wildcard": "",
            "cycle": 1
        }
    },
    "16": {
        "class_type": "SaveImage",
        "_meta": {
            "title": "修脸后"
        },
        "inputs": {
            "images": [
                "15",
                0
            ],
            "filename_prefix": "fd_fixed"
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

    // Replace prompt texts: the main CLIPTextEncode gets the scene; a face-detail
    // encode (text containing "close-up") keeps its close-up framing. Solo/female
    // tokens are enforced plugin-side — the model occasionally drops them.
    for (const nodeId of Object.keys(workflow)) {
        const node = workflow[nodeId];
        if (node?.class_type !== "CLIPTextEncode") continue;
        const current = String(node?.inputs?.text || "");
        if (/close-up/i.test(current)) {
            node.inputs.text = current.includes("kn001") ? current : `photo of kn001, 1girl, solo, alone, only one person, close-up of face`;
        } else {
            let prompt = /kn001/i.test(scenePrompt) ? scenePrompt : `photo of kn001, ${scenePrompt}`;
            // Front-load the solo/female tokens right after the trigger word —
            // tail-position tokens get ignored by the turbo model (cfg 1).
            prompt = prompt.replace(/^photo of kn001,\s*/i, "photo of kn001, 1girl, solo, alone, only one person in frame, no other people, ");
            if (!/1girl/i.test(prompt)) prompt = `photo of kn001, 1girl, solo, alone, only one person in frame, ${prompt}`;
            node.inputs.text = prompt;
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

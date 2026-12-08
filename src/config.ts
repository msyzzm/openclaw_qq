import { z } from "zod";

const normalizeLooseString = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeLooseString(item))
      .filter((item): item is string => Boolean(item && item.trim().length > 0))
      .join(",");
  }
  if (typeof value === "object") {
    const values = Object.values(value as Record<string, unknown>);
    return values
      .map((item) => normalizeLooseString(item))
      .filter((item): item is string => Boolean(item && item.trim().length > 0))
      .join(",");
  }
  return String(value).trim();
};

const IdListStringSchema = z.preprocess((value) => {
  const normalized = normalizeLooseString(value);
  if (normalized === undefined) return undefined;
  return normalized.replace(/^"|"$|^'|'$/g, "").trim();
}, z.string().optional().default(""));

const NumberInputSchema = (defaultValue: number) => z.preprocess((value) => {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") return value;
  const normalized = normalizeLooseString(value);
  if (!normalized) return undefined;
  const cleaned = normalized.replace(/^"|"$|^'|'$/g, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : value;
}, z.number().optional().default(defaultValue));

const BooleanInputSchema = (defaultValue: boolean) => z.preprocess((value) => {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "boolean") return value;
  const normalized = normalizeLooseString(value)?.toLowerCase().trim();
  if (!normalized) return undefined;
  if (["true", "1", "yes", "y", "on"].includes(normalized)) return true;
  if (["false", "0", "no", "n", "off"].includes(normalized)) return false;
  return value;
}, z.boolean().optional().default(defaultValue));

const KeywordTriggersSchema = z.preprocess((value) => {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeLooseString(item) ?? "")
      .map((item) => item.replace(/^"|"$|^'|'$/g, "").trim())
      .filter(Boolean)
      .join(", ");
  }
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map((item) => normalizeLooseString(item) ?? "")
      .map((item) => item.replace(/^"|"$|^'|'$/g, "").trim())
      .filter(Boolean)
      .join(", ");
  }
  return String(value).replace(/^"|"$|^'|'$/g, "").trim();
}, z.string().optional().default(""));

export const QQConfigSchema = z.object({
  protocol: z.preprocess(
    (value) => normalizeLooseString(value)?.toLowerCase(),
    z.enum(["onebot", "milky"]).optional().default("onebot")
  ).describe("连接协议。onebot=OneBot v11 WebSocket（默认）；milky=Milky 协议（HTTP API + WebSocket 事件）。"),
  wsUrl: z.preprocess((value) => normalizeLooseString(value), z.string().url().optional()).describe("OneBot WebSocket 地址（protocol=onebot 时使用）。示例：ws://127.0.0.1:3001"),
  milkyUrl: z.preprocess((value) => normalizeLooseString(value), z.string().url().optional()).describe("Milky 协议 HTTP 基础 URL（protocol=milky 时使用）。示例：http://127.0.0.1:6727"),
  accessToken: z.preprocess((value) => normalizeLooseString(value), z.string().optional()).describe("访问令牌（Token）。需与 NapCat/Milky 配置一致。"),
  admins: IdListStringSchema.describe("管理员QQ号（字符串）。Web表单直接填：10000001,123456789；Raw JSON 填：\"10000001,123456789\"。"),
  requireMention: BooleanInputSchema(true).describe("群聊触发门槛（含命令）。true=仅在被@/回复机器人/命中关键词时触发；若同时开启 keywordOnlyTrigger，则群聊只认关键词。false=群内普通消息与命令都可能触发（容易被刷，谨慎关闭）。"),
  systemPrompt: z.preprocess((value) => normalizeLooseString(value), z.string().optional()).describe("系统提示词。示例：你是一个高效、礼貌的助理。"),
  enableDeduplication: BooleanInputSchema(true).describe("启用消息去重，避免重复回复。"),
  enableErrorNotify: BooleanInputSchema(true).describe("调用失败时是否给用户提示。"),
  adminOnlyChat: BooleanInputSchema(false).describe("仅管理员可触发聊天（防盗刷推荐开启）。"),
  notifyNonAdminBlocked: BooleanInputSchema(false).describe("启用管理员模式后，是否提示非管理员“无权限”。"),
  nonAdminBlockedMessage: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("当前仅管理员可触发机器人。\n如需使用请联系管理员。")).describe("非管理员被拦截时的提示文案。"),
  blockedNotifyCooldownMs: NumberInputSchema(10000).describe("非管理员拦截提示防抖时长（毫秒）。10秒可填 10000。"),
  enableEmptyReplyFallback: BooleanInputSchema(true).describe("空回复兜底开关。开启后，若模型返回空内容，会自动给出提示，避免群里看起来像无响应。"),
  emptyReplyFallbackText: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("⚠️ 本轮模型返回空内容。请重试，或先执行 /newsession 后再试。")).describe("空回复兜底文案。示例：⚠️ 本轮模型返回空内容，请 /newsession 后重试。"),
  maxRetries: NumberInputSchema(0).describe("模型请求失败或返回空回复时的最大自动重试次数。默认 0（关闭自动重试）。"),
  retryDelayMs: NumberInputSchema(3000).describe("自动重试之间的间隔时间（毫秒，默认 3000；仅在 maxRetries > 0 时生效）。"),
  fastFailErrors: z.array(z.string()).optional().default([]).describe("快速跳过错误关键词列表。默认空数组（关闭）；填写如 401、Unauthorized、余额不足 后，命中时会直接跳过当前模型。"),
  showProcessingStatus: BooleanInputSchema(true).describe("忙碌状态可视化开关（默认开启）。开启后，机器人在群里处理任务时会临时把自己的群名片改成“(输入中)”后缀。"),
  showReplySessionSource: BooleanInputSchema(true).describe("是否在每次面向用户的回复前附加来源会话标记，例如 `(from 会话写方案)` 或 `(from 主会话)`。默认开启；使用 /临时 功能区分上下文时尤其有用。"),
  mentionSenderOnReply: BooleanInputSchema(true).describe("群聊回复时是否在消息开头 @触发者。默认开启；关闭后回复不带 @ 前缀。"),
  processingStatusDelayMs: NumberInputSchema(500).describe("触发“输入中”群名片后缀的延迟（毫秒，默认 500）。"),
  processingStatusIntervalMs: NumberInputSchema(0).describe("保留字段（当前未使用）。"),
  processingStatusText: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("输入中")).describe("忙碌后缀文本（默认“输入中”）。示例：输入中。"),
  processingPulseText: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("")).describe("保留字段（当前未使用）。"),
  autoApproveRequests: BooleanInputSchema(false).describe("自动通过好友申请/群邀请。"),
  maxMessageLength: NumberInputSchema(4000).describe("单条消息最大长度，超出后自动分段发送。"),
  formatMarkdown: BooleanInputSchema(false).describe("把 Markdown 转纯文本，QQ 显示更清晰。"),
  antiRiskMode: BooleanInputSchema(false).describe("风控规避模式（例如处理 URL 发送样式）。"),
  allowedGroups: IdListStringSchema.describe("允许响应的群号白名单（字符串）。Web表单填：20000001 123456789；Raw JSON 填：\"20000001 123456789\"。"),
  lurkGroups: IdListStringSchema.describe("潜伏群列表（字符串）。这些群的消息会进agent但任何直接回复都被吞掉（被@也不回）；仅当回复以 [转发到主群] 开头时重定向发送到 lurkForwardTarget。Raw JSON 填：\"300000012,300000013\"。"),
  lurkQueueDebounceMs: NumberInputSchema(0).describe("潜伏群消息合并窗口（毫秒）。0=跟随 queueDebounceMs。10分钟=600000，即攒10分钟的媒体消息一次性判断。"),
  mentionOnlyGroups: IdListStringSchema.describe("仅@触发的群列表（字符串）。这些群无视 requireMention=false，只有被@/回复/命中关键词才响应，agent 不主动说话。Raw JSON 填：\"472992643\"。"),
  lurkForwardTarget: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("")).describe("潜伏群内容转发目标群号。留空时 [转发到主群] 消息也会被丢弃。"),
  blockedUsers: IdListStringSchema.describe("用户黑名单QQ号（字符串）。Web表单填：30000001 或 30000001,10002；Raw JSON 填：\"30000001\"。"),
  historyLimit: NumberInputSchema(0).describe("群历史注入条数。默认0（推荐，依赖会话系统）；需强保留原文时可设 3~5。"),
  keywordOnlyTrigger: BooleanInputSchema(false).describe("群聊仅关键词触发开关。开启后，@机器人/回复机器人消息不再触发；建议配合 keywordTriggers 一起使用。适合与其他机器人共用同一 QQ 账号时避免双重回复。"),
  silentMarker: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("")).describe("沉默标记。非空时，若模型整段回复恰好等于该标记（如 [SILENT]），则不向 QQ 发送任何消息——配合 requireMention=false 可实现“agent 自己判断要不要说话”。默认空（关闭）。"),
  proactiveReplyCooldownMs: NumberInputSchema(0).describe("群聊主动发言冷却（毫秒）。非@/非回复触发的回复，在该间隔内的后续主动回复会被丢弃；被@和被回复不受限制。默认 0（关闭）。10分钟可填 600000。"),
  maxReplyChars: NumberInputSchema(0).describe("单条回复的硬性字数上限。超过时在句号/感叹号等边界截断并加省略号；0=关闭。建议 80。"),
  maxMentionReplyChars: NumberInputSchema(800).describe("被@/被回复触发的回复的字数上限（通常是要正经回答或总结）。超过时截断；0=不限制。默认 800。"),
  keywordTriggers: KeywordTriggersSchema.describe("关键词触发（字符串）。Web表单填：小助手, 帮我；Raw JSON 填：\"小助手, 帮我\"。当 requireMention=true 时，命中关键词可不@直接触发；当 requireMention=false 时，关键词不是必需条件；当 keywordOnlyTrigger=true 时，群聊里只有命中这些关键词才会触发。"),
  allowBareGroupCommands: BooleanInputSchema(false).describe("群聊里是否允许只发 /model 这类裸 slash 指令就直接触发。默认关闭；关闭后需配合关键词触发，例如“椰子 /model”。"),
  enableDynamicModelCatalog: BooleanInputSchema(false).describe("是否让本地 /model 列表主动探测各 provider 的 /models 并展示全量模型。默认关闭，保持更接近原版 OpenClaw 的 /model；如需动态聚合模型目录再手动开启。"),
  enableTTS: BooleanInputSchema(false).describe("是否启用语音回复（依赖 OneBot 服务端支持）。"),
  sharedMediaHostDir: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("")).describe("可选：宿主机共享媒体目录（供 NapCat 容器访问）。示例：/Users/xxx/openclaw_qq/deploy/napcat/shared_media。"),
  sharedMediaContainerDir: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("/openclaw_media")).describe("可选：共享目录在 NapCat 容器内的挂载路径。默认 /openclaw_media。"),
  enableGuilds: BooleanInputSchema(true).describe("是否启用 QQ 频道（Guild）支持。"),
  enrichReplyForwardContext: BooleanInputSchema(true).describe("是否递归解析 reply/forward 并注入多层上下文。默认开启。"),
  cacheInboundImagesToLocal: BooleanInputSchema(true).describe("是否将当前消息以及引用/转发上下文里识别到的图片缓存到本地 MediaPaths。默认开启，便于 ACP 与多模态 agent 实际读图；关闭后仅保留 URL 提示，部分 agent 可能只能看到文字。"),
  blockStreaming: BooleanInputSchema(true).describe("是否按 assistant message 分块发送回复。默认开启，推荐配合 message_end，让 commentary/final 按完整消息落地。"),
  blockStreamingBreak: z.preprocess((value) => normalizeLooseString(value)?.toLowerCase(), z.enum(["text_end", "message_end"]).optional().default("message_end")).describe("分块发送的边界。默认 message_end：等单条 assistant message 完整生成后再发，更适合 QQ 群聊。"),
  maxReplyLayers: NumberInputSchema(5).describe("reply 最大递归层数。默认 5。"),
  maxForwardLayers: NumberInputSchema(5).describe("forward 最大递归层数。默认 5。"),
  maxForwardMessagesPerLayer: NumberInputSchema(8).describe("每层 forward 最多展开多少条子消息。默认 8。"),
  maxCharsPerLayer: NumberInputSchema(900).describe("每层注入文本最大字符数。默认 900。"),
  maxTotalContextChars: NumberInputSchema(3000).describe("reply/forward 总注入字符上限。默认 3000。"),
  includeSenderInLayers: BooleanInputSchema(true).describe("层级上下文里是否包含发送者昵称/ID。"),
  includeCurrentOutline: BooleanInputSchema(true).describe("是否注入当前消息概要层。"),
  rateLimitMs: NumberInputSchema(1000).describe("多段消息发送间隔（毫秒）。建议 1000。"),
  enableQueueNotify: BooleanInputSchema(true).describe("当消息进入防抖合并队列时，是否发送提示（由于已经是静默合并，建议设为false或保持默认）。"),
  queueDebounceMs: NumberInputSchema(0).describe("连续消息合并防抖等待时间（毫秒，默认 0=关闭；大于 0 时才会开启明显的消息合并窗口）。"),
  injectGatewayMeta: BooleanInputSchema(false).describe("是否在系统提示前注入隐藏 QQ 网关元数据（会话来源、触发方式、会话标签等）。默认关闭。"),
  interruptOnNewMessage: BooleanInputSchema(false).describe("同会话新消息到达时，是否中断上一轮回复并优先处理最新请求。默认关闭。"),
  forwardLongReplyThreshold: NumberInputSchema(300).describe("final_answer 长回复自动转为 QQ 合并转发的阈值（字符数）。默认 300；commentary 仍按普通消息发送。"),
  forwardNodeCharLimit: NumberInputSchema(0).describe("启用长回复合并转发时，每个转发节点的最大字符数。默认 0，表示不按长度拆节点；同一轮回复的多条 assistant message 会尽量合并进一个转发。"),
  forwardNodeName: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("OpenClaw")).describe("启用长回复合并转发时，节点显示昵称。默认 OpenClaw。"),
  apiEnabled: BooleanInputSchema(true).describe("是否启用外部发送 API（HTTP）。开启后外部服务可 POST http://<host>:<port>/send?group=<群号> 让机器人把文件发到指定群。默认开启（仅 onebot 协议）。"),
  apiListenHost: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("0.0.0.0")).describe("外部发送 API 监听地址。默认 0.0.0.0（局域网可访问）；只允许本机调用时改 127.0.0.1。"),
  apiPort: NumberInputSchema(7600).describe("外部发送 API 端口。默认 7600。"),
  apiToken: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("")).describe("外部发送 API 访问令牌。留空=不鉴权（仅建议可信内网使用）。调用时用 Authorization: Bearer <token> 或 ?token= 传递。"),
  apiAllowedGroups: IdListStringSchema.describe("外部发送 API 允许的目标群号白名单。留空=允许任意群号。Raw JSON 填：\"960758971,472992643\"。"),
  apiMaxBodyMb: NumberInputSchema(100).describe("外部发送 API 单次上传体积上限（MB）。默认 100。"),
  apiPublicBaseUrl: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("")).describe("供 NapCat 容器回源下载文件的基准 URL（用于群文件上传）。留空=自动探测 docker 网桥地址，如 http://172.17.0.1:7600。"),
  comfyUrl: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("")).describe("ComfyUI 服务地址（API 端口，如 http://192.168.1.234:8188）。非空且 tavernAutoImage 开启时，persona agent 会话的 <scene> 指令会触发生图。"),
  comfyTriggerWord: z.preprocess((value) => normalizeLooseString(value), z.string().optional().default("yuna")).describe("场景图 LoRA 触发词（默认 yuna）。插件会把它锁在提示词开头，并补 1girl/solo 单人 token。"),
  tavernAutoImage: BooleanInputSchema(false).describe("persona agent（如酒馆角色）会话自动场景配图开关。模型回复中的 <scene>描述</scene> 会被剥掉并提交 ComfyUI 生成图片发回会话。").default(false),
}).passthrough();

export type QQConfig = z.infer<typeof QQConfigSchema>;

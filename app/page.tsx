"use client";

import { useMemo, useState } from "react";

type TreeNode = { id: string; title: string; depth: number; parent?: string; count?: number; open?: boolean };
type Message = { id: number; role: "user" | "ai"; time: string; text: string; card?: { title: string; body: string } };

const treeNodes: TreeNode[] = [
  { id: "ai", title: "AI Infra", depth: 0, count: 24, open: true },
  { id: "inference", title: "大模型推理", depth: 1, parent: "ai", open: true },
  { id: "kv", title: "KV Cache", depth: 2, parent: "inference" },
  { id: "paged", title: "PagedAttention", depth: 3, parent: "kv" },
  { id: "batch", title: "连续批处理", depth: 2, parent: "inference" },
  { id: "serving", title: "模型服务化", depth: 1, parent: "ai", open: true },
  { id: "vllm", title: "vLLM", depth: 2, parent: "serving" },
  { id: "parallel", title: "分布式推理", depth: 1, parent: "ai", open: true },
  { id: "tensor", title: "Tensor Parallel", depth: 2, parent: "parallel" },
];

const conversations = [
  { id: "paged", title: "理解 PagedAttention", meta: "刚刚 · 6 条消息", tags: ["KV Cache", "PagedAttention"], tone: "violet", initial: "P" },
  { id: "vllm", title: "vLLM 调度机制", meta: "昨天 · 18 条消息", tags: ["vLLM"], tone: "blue", initial: "V" },
  { id: "tensor", title: "Tensor Parallel 原理", meta: "8 月 26 日 · 12 条消息", tags: ["分布式推理"], tone: "green", initial: "T" },
];

const initialMessages: Message[] = [
  { id: 1, role: "user", time: "14:32", text: "为什么传统 KV Cache 会造成显存浪费？PagedAttention 是怎么解决这个问题的？" },
  { id: 2, role: "ai", time: "14:32", text: "关键矛盾在于：传统系统会为每个请求预留一块连续、按最大长度估算的显存，但实际生成长度很难提前知道。", card: { title: "连续内存 → 分页管理", body: "PagedAttention 借鉴操作系统虚拟内存，把 KV Cache 切成固定大小的 Block。逻辑上连续，物理上可以离散存放。" } },
  { id: 3, role: "ai", time: "14:34", text: "这样既消除了外部碎片，也让不同请求可以按需分配显存。它把“为最坏情况预留”变成了“用多少，分多少”。" },
];

const descendantsOf = (id: string) => {
  const result: string[] = [];
  const visit = (parent: string) => treeNodes.filter((node) => node.parent === parent).forEach((node) => { result.push(node.id); visit(node.id); });
  visit(id);
  return result;
};

export default function Home() {
  const [query, setQuery] = useState("");
  const [mapView, setMapView] = useState<"tree" | "graph">("tree");
  const [selectedTags, setSelectedTags] = useState<string[]>(["kv", "paged"]);
  const [activeConversation, setActiveConversation] = useState("paged");
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [selectedMessages, setSelectedMessages] = useState<number[]>([2, 3]);
  const [draft, setDraft] = useState("");
  const [digestOpen, setDigestOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, "accept" | "reject" | "edit">>({});
  const [toast, setToast] = useState("");

  const active = conversations.find((item) => item.id === activeConversation) ?? conversations[0];
  const selectedNodes = treeNodes.filter((node) => selectedTags.includes(node.id));
  const visibleNodes = treeNodes.filter((node) => node.title.toLowerCase().includes(query.toLowerCase()));

  const checkState = (node: TreeNode) => {
    const descendants = descendantsOf(node.id);
    if (selectedTags.includes(node.id) && descendants.every((id) => selectedTags.includes(id))) return "full";
    if (selectedTags.includes(node.id) || descendants.some((id) => selectedTags.includes(id))) return "partial";
    return "none";
  };

  const toggleNode = (id: string) => {
    const ids = [id, ...descendantsOf(id)];
    const fullySelected = ids.every((item) => selectedTags.includes(item));
    setSelectedTags((current) => fullySelected ? current.filter((item) => !ids.includes(item)) : Array.from(new Set([...current, ...ids])));
  };

  const toggleMessage = (id: number) => setSelectedMessages((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

  const sendMessage = () => {
    const value = draft.trim();
    if (!value) return;
    const nextId = Math.max(...messages.map((item) => item.id)) + 1;
    setMessages((current) => [...current, { id: nextId, role: "user", time: "现在", text: value }, { id: nextId + 1, role: "ai", time: "现在", text: "这是一个交互原型：你的问题已经记录到当前学习会话。接入 API Key 后，这里会返回带有知识树上下文的真实回答。" }]);
    setDraft("");
    setToast("消息已加入当前学习会话");
    window.setTimeout(() => setToast(""), 2200);
  };

  const completeDigest = () => {
    setDigestOpen(false);
    setSelectedMessages([]);
    setToast("已写入 2 条知识，并将会话移入归档空间");
    window.setTimeout(() => setToast(""), 2800);
  };

  const graphNodes = useMemo(() => [
    { id: "ai", label: "AI Infra", x: 49, y: 45, size: "xl" },
    { id: "inference", label: "大模型推理", x: 27, y: 27, size: "lg" },
    { id: "serving", label: "模型服务化", x: 72, y: 27, size: "lg" },
    { id: "kv", label: "KV Cache", x: 18, y: 60, size: "md" },
    { id: "paged", label: "PagedAttention", x: 36, y: 74, size: "md" },
    { id: "vllm", label: "vLLM", x: 77, y: 66, size: "md" },
    { id: "tensor", label: "Tensor Parallel", x: 59, y: 79, size: "sm" },
  ], []);

  return (
    <main className="app-shell">
      <aside className="rail">
        <button className="brand" aria-label="知径首页">知</button>
        <nav className="rail-nav" aria-label="主导航">
          <button className="rail-btn active" title="学习工作台">✦</button>
          <button className="rail-btn" title="知识图谱" onClick={() => setMapView("graph")}>⌘</button>
          <button className="rail-btn" title="搜索" onClick={() => document.querySelector<HTMLInputElement>(".search-box input")?.focus()}>⌕</button>
        </nav>
        <button className="rail-btn rail-bottom" title="设置" onClick={() => setSettingsOpen(true)}>⚙</button>
      </aside>

      <aside className="knowledge-panel">
        <div className="panel-heading">
          <div><span className="eyebrow">KNOWLEDGE MAP</span><h1>知识地图</h1></div>
          <button className="icon-button" aria-label="新建知识点" onClick={() => { setToast("可在这里新建、移动或拆分知识点"); window.setTimeout(() => setToast(""), 2200); }}>＋</button>
        </div>
        <div className="view-tabs" role="tablist">
          <button className={mapView === "tree" ? "selected" : ""} onClick={() => setMapView("tree")} role="tab" aria-selected={mapView === "tree"}>列表树</button>
          <button className={mapView === "graph" ? "selected" : ""} onClick={() => setMapView("graph")} role="tab" aria-selected={mapView === "graph"}>图谱</button>
        </div>
        {mapView === "tree" ? <>
          <label className="search-box"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索知识点" /><kbd>⌘ K</kbd></label>
          <div className="tree-list">
            {visibleNodes.map((node) => {
              const state = checkState(node);
              return <button key={node.id} className={`tree-row ${selectedTags.includes(node.id) ? "active" : ""}`} style={{ paddingLeft: 10 + node.depth * 20 }} onClick={() => toggleNode(node.id)} title={state === "partial" ? "部分子节点已选" : undefined}>
                <span className="caret">{node.open ? "⌄" : node.depth < 2 ? "›" : ""}</span>
                <span className={`checkbox ${state}`}>{state === "full" ? "✓" : state === "partial" ? "−" : ""}</span>
                <span className="tree-title">{node.title}</span>{node.count && <span className="count">{node.count}</span>}
              </button>;
            })}
          </div>
        </> : <div className="graph-canvas" aria-label="知识图谱视图">
          <span className="graph-line l1"/><span className="graph-line l2"/><span className="graph-line l3"/><span className="graph-line l4"/><span className="graph-line l5"/><span className="graph-line l6 dashed"/>
          {graphNodes.map((node) => <button key={node.id} className={`graph-node ${node.size} ${selectedTags.includes(node.id) ? "selected" : ""}`} style={{ left: `${node.x}%`, top: `${node.y}%` }} onClick={() => toggleNode(node.id)}>{node.label}</button>)}
          <div className="graph-legend"><span><i className="solid-line"/>层级</span><span><i className="dash-line"/>关联</span></div>
        </div>}
        <div className="map-summary"><div className="summary-orb"><span>24</span><small>知识点</small></div><div><strong>本周沉淀 6 条</strong><p>你的知识地图正在生长</p></div></div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div><div className="breadcrumb">学习工作台 <span>/</span> 大模型推理</div><h2>{active.title}</h2></div>
          <div className="top-actions"><span className="sync-status"><i /> 已保存在本机</span><div className="menu-anchor"><button className="more-button" aria-label="更多操作" onClick={() => setMoreOpen(!moreOpen)}>•••</button>{moreOpen && <div className="more-menu"><button onClick={() => setSettingsOpen(true)}>会话设置</button><button className="danger" onClick={() => { setDeleteOpen(true); setMoreOpen(false); }}>删除对话</button></div>}</div></div>
        </header>
        <div className="context-bar">
          <span className="context-label">本次学习</span>
          {selectedNodes.map((node, index) => <span className={`tag ${index === selectedNodes.length - 1 ? "accent" : ""}`} key={node.id}>{node.title}<button aria-label={`移除 ${node.title}`} onClick={() => toggleNode(node.id)}>×</button></span>)}
          <button className="add-tag" onClick={() => document.querySelector<HTMLInputElement>(".search-box input")?.focus()}>＋ 添加知识点</button>
          {selectedTags.length > 0 && <button className="clear-tag" onClick={() => setSelectedTags([])}>清空</button>}
        </div>
        <div className="chat-scroll">
          <div className="date-rule"><span>今天 14:32</span></div>
          {messages.map((message) => <article key={message.id} className={`message ${message.role === "user" ? "user-message" : "ai-message"} ${selectedMessages.includes(message.id) ? "selected" : ""}`}>
            <button className="select-check" aria-label={`${selectedMessages.includes(message.id) ? "取消选择" : "选择"}此消息`} onClick={() => toggleMessage(message.id)}>{selectedMessages.includes(message.id) ? "✓" : ""}</button>
            <div className={`avatar ${message.role === "user" ? "user-avatar" : "ai-avatar"}`}>{message.role === "user" ? "杨" : "✦"}</div>
            <div className="message-body">
              <div className="message-meta">{message.role === "user" ? "你" : "知径 AI"}{message.role === "ai" && <span className="model-pill">深度思考</span>}<span>{message.time}</span></div>
              <div className={`bubble ${message.role === "user" ? "user-bubble" : "ai-bubble"}`}><p>{message.text}</p>{message.card && <div className="insight-card"><div className="insight-icon">01</div><div><strong>{message.card.title}</strong><p>{message.card.body}</p></div></div>}</div>
            </div>
          </article>)}
          <div className="selection-hint"><span>✓</span> 点击消息旁的圆框，选择值得沉淀的内容</div>
        </div>
        <footer className="composer-wrap">
          <div className="composer"><textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }} placeholder="继续追问，或输入你想学习的内容…" aria-label="消息输入框" /><div className="composer-actions"><div><button aria-label="添加附件">＋</button><button className="mode-button">✦ 深度思考⌄</button></div><button className="send-button" aria-label="发送消息" onClick={sendMessage}>↑</button></div></div>
          <div className="composer-foot"><span>AI 可能会犯错，请核对重要信息</span><button className="digest-button" onClick={() => setDigestOpen(true)} disabled={!selectedMessages.length}><span>✦</span> 消化选中 <em>{selectedMessages.length}</em></button></div>
        </footer>
      </section>

      <aside className="conversation-panel">
        <div className="conversation-head"><div><span className="eyebrow">LEARNING SESSIONS</span><h3>活跃对话</h3></div><button className="new-chat" onClick={() => { setActiveConversation("new"); setMessages([]); setSelectedTags([]); setSelectedMessages([]); }}>＋ 新建</button></div>
        <div className="conversation-list">
          {activeConversation === "new" && <button className="conversation active"><span className="conv-icon warm">新</span><span><strong>未命名学习会话</strong><small>刚刚 · 0 条消息</small></span></button>}
          {conversations.map((item) => <button key={item.id} className={`conversation ${activeConversation === item.id ? "active" : ""}`} onClick={() => { setActiveConversation(item.id); setMessages(initialMessages); setSelectedMessages(item.id === "paged" ? [2, 3] : []); }}><span className={`conv-icon ${item.tone}`}>{item.initial}</span><span><strong>{item.title}</strong><small>{item.meta}</small>{item.tags.map((tag) => <i key={tag}>{tag}</i>)}</span></button>)}
        </div>
        <div className="conversation-footer"><span><i /> {activeConversation === "new" ? 4 : 3} 个活跃对话</span><button onClick={() => setSettingsOpen(true)}>整理对话 ↗</button></div>
      </aside>

      {digestOpen && <div className="modal-backdrop" onMouseDown={() => setDigestOpen(false)}><section className="modal digest-modal" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="AI 消化审核">
        <header className="modal-head"><div><span className="eyebrow">AI DIGEST REVIEW</span><h2>把这次学习，变成你的知识</h2><p>AI 已从 {selectedMessages.length} 条消息中筛出 2 条候选与 1 条结构建议。</p></div><button onClick={() => setDigestOpen(false)} aria-label="关闭">×</button></header>
        <div className="digest-progress"><span className="done">1 选择内容</span><i/><span className="active">2 审核候选</span><i/><span>3 写入知识树</span></div>
        <div className="digest-body">
          <div className="digest-section-title"><span>知识点候选</span><small>内容层 · 学到了什么</small></div>
          <article className={`candidate ${decisions.paged ?? ""}`}><div className="candidate-type l1">L1 核心知识</div><div className="candidate-main"><h4>PagedAttention 的分页式 KV Cache</h4><p>通过固定大小的 Block 管理 KV Cache，实现逻辑连续、物理离散的按需显存分配，显著减少内外部碎片。</p><div className="source-quote">“逻辑上连续，物理上可以离散存放。” <button>查看原文 ↗</button></div><div className="landing">建议落点 <strong>KV Cache / PagedAttention</strong><span>P0 · 当前标签</span></div></div><Decision id="paged" value={decisions.paged} onChange={(value) => setDecisions({ ...decisions, paged: value })}/></article>
          <article className={`candidate ${decisions.memory ?? ""}`}><div className="candidate-type l2">L2 过程沉淀</div><div className="candidate-main"><h4>显存优化的判断方法</h4><p>把“为最坏情况预留”转化为“按实际使用分配”，是排查推理显存浪费时可复用的思考框架。</p><div className="source-quote">“用多少，分多少。” <button>查看原文 ↗</button></div><div className="landing">建议落点 <strong>KV Cache</strong><span>P0 · 当前标签</span></div></div><Decision id="memory" value={decisions.memory} onChange={(value) => setDecisions({ ...decisions, memory: value })}/></article>
          <div className="digest-section-title structure"><span>知识树修改意见</span><small>结构层 · 树怎么组织更合理</small></div>
          <article className={`candidate suggestion ${decisions.move ?? ""}`}><div className="candidate-type move">MOVE</div><div className="candidate-main"><h4>将 PagedAttention 移到 KV Cache 优化下</h4><p>它解决的是 KV Cache 的物理内存管理问题，作为“优化方法”的子节点，比与 KV Cache 平级更准确。</p><div className="tree-move"><span>大模型推理 / PagedAttention</span><b>→</b><strong>KV Cache / PagedAttention</strong></div></div><Decision id="move" value={decisions.move} onChange={(value) => setDecisions({ ...decisions, move: value })}/></article>
        </div>
        <footer className="modal-footer"><div><strong>{Object.values(decisions).filter((value) => value === "accept").length}</strong> 条将被采纳 · <strong>{Object.values(decisions).filter((value) => value === "reject").length}</strong> 条否决</div><div><button className="secondary" onClick={() => setDigestOpen(false)}>稍后处理</button><button className="primary" onClick={completeDigest}>确认并归档 →</button></div></footer>
      </section></div>}

      {settingsOpen && <div className="modal-backdrop" onMouseDown={() => setSettingsOpen(false)}><section className="modal settings-modal" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="设置与归档空间">
        <aside className="settings-nav"><div className="settings-brand">知</div><button className="active">归档空间 <span>8</span></button><button>模型与 API</button><button>数据管理</button><button>外观偏好</button><small>知径 · 数据仅保存在本机</small></aside>
        <div className="settings-content"><header><div><span className="eyebrow">ARCHIVE SPACE</span><h2>归档空间</h2><p>已消化的学习过程保留在这里，知识来源随时可追溯。</p></div><button onClick={() => setSettingsOpen(false)}>×</button></header><div className="archive-tools"><label>⌕ <input placeholder="搜索归档内容" /></label><button>全部标签⌄</button><button>导出数据 ↗</button></div><div className="archive-group"><div className="archive-date">今天 <span>1 个会话</span></div><article className="archive-card"><div className="archive-icon">P</div><div><h4>理解 PagedAttention</h4><p>消化于今天 14:48 · 采纳 2 条知识 · 1 条结构调整</p><span>KV Cache</span><span>PagedAttention</span></div><button>查看溯源 →</button></article></div><div className="archive-group"><div className="archive-date">本周 <span>2 个会话</span></div>{conversations.slice(1).map((item) => <article className="archive-card muted" key={item.id}><div className={`archive-icon ${item.tone}`}>{item.initial}</div><div><h4>{item.title}</h4><p>{item.meta} · 已完整保留原始对话与消化结果</p>{item.tags.map((tag) => <span key={tag}>{tag}</span>)}</div><button>查看溯源 →</button></article>)}</div></div>
      </section></div>}

      {deleteOpen && <div className="modal-backdrop"><section className="modal confirm-modal" role="alertdialog" aria-modal="true"><div className="warning-icon">!</div><h3>确认删除该对话？</h3><p>删除后不可恢复，也不会进入归档空间。知识树中已存在的内容不受影响。</p><div><button onClick={() => setDeleteOpen(false)}>取消</button><button className="delete" onClick={() => { setDeleteOpen(false); setToast("对话已删除（原型演示）"); }}>确认删除</button></div></section></div>}
      {toast && <div className="toast"><span>✓</span>{toast}</div>}
    </main>
  );
}

function Decision({ value, onChange }: { id: string; value?: "accept" | "reject" | "edit"; onChange: (value: "accept" | "reject" | "edit") => void }) {
  return <div className="decision"><button className={value === "accept" ? "active accept" : ""} onClick={() => onChange("accept")}>✓ 采纳</button><button className={value === "edit" ? "active edit" : ""} onClick={() => onChange("edit")}>✎ 编辑</button><button className={value === "reject" ? "active reject" : ""} onClick={() => onChange("reject")}>× 否决</button></div>;
}

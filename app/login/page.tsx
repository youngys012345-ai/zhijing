"use client";

import { ArrowLeft, ArrowRight, BookOpen, CheckCircle, Graph, LockKey, Sparkle, UserCircle, UserPlus, WarningCircle } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandLogo } from "../components/BrandLogo";
import { HeroKnowledgeField } from "../components/HeroKnowledgeField";
import { currentLocalUserStorageKey, localAccountId, localUsersStorageKey } from "../lib/local-account";

type AuthMode = "login" | "register";
type ShowcaseView = "product" | "features" | "philosophy" | "about";
type LocalUser = { id: string; email: string; name: string; passwordHash: string; createdAt: string };

const demoUser: LocalUser = { id: localAccountId("test@example.com"), email: "test@example.com", name: "test", passwordHash: "ef797c8118f02dfb649607dd5d3f8c7623048c9c063d532cc95c5ed7a898a64f", createdAt: "2026-01-01T00:00:00.000Z" };
const showcaseTabs: { id: ShowcaseView; label: string }[] = [
  { id: "product", label: "主页" },
  { id: "features", label: "功能" },
  { id: "philosophy", label: "理念" },
  { id: "about", label: "关于" },
];

async function hashPassword(password: string) {
  const bytes = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readUsers(): LocalUser[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(localUsersStorageKey) || "[]") as unknown;
    const users = Array.isArray(parsed) ? parsed.filter((item): item is Omit<LocalUser, "id"> & { id?: string } => Boolean(item && typeof item === "object" && "email" in item && "passwordHash" in item)).map((user) => ({ ...user, id: user.id || localAccountId(user.email) })) : [];
    return [demoUser, ...users.filter((user) => user.email !== demoUser.email)];
  } catch {
    return [demoUser];
  }
}

export default function LoginPage() {
  const reduceMotion = useReducedMotion();
  const [activeShowcase, setActiveShowcase] = useState<ShowcaseView>("product");
  const [authOpen, setAuthOpen] = useState(false);
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("test@example.com");
  const [password, setPassword] = useState("12345678");
  const [notice, setNotice] = useState<{ type: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoGateEnabled, setDemoGateEnabled] = useState(false);
  const authStageRef = useRef<HTMLDivElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const authReturnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/demo-auth", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ enabled?: boolean; authenticated?: boolean }>)
      .then((body: { enabled?: boolean; authenticated?: boolean }) => {
        if (!active) return;
        setDemoGateEnabled(body.enabled === true);
        if (body.enabled) {
          setEmail("");
          setPassword("");
        }
        if (body.enabled && body.authenticated) window.location.replace("/");
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const closeAuth = useCallback(() => {
    setAuthOpen(false);
    window.requestAnimationFrame(() => authReturnFocusRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!authOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusableSelector = "button:not([disabled]):not([tabindex='-1']), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";
    const focusForm = window.requestAnimationFrame(() => emailInputRef.current?.focus());
    const keepFocusInDialog = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeAuth();
        return;
      }
      if (event.key !== "Tab" || !authStageRef.current) return;
      const focusable = [...authStageRef.current.querySelectorAll<HTMLElement>(focusableSelector)].filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1) ?? first;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", keepFocusInDialog);
    return () => {
      window.cancelAnimationFrame(focusForm);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", keepFocusInDialog);
    };
  }, [authOpen, closeAuth]);

  const openAuth = () => {
    authReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMode("login");
    setEmail(demoGateEnabled ? "" : demoUser.email);
    setPassword(demoGateEnabled ? "" : "12345678");
    setNotice(null);
    setAuthOpen(true);
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setNotice(null);
    setName("");
    setEmail(nextMode === "login" ? demoUser.email : "");
    setPassword(nextMode === "login" ? "12345678" : "");
  };

  const submitAuth = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) return;
    if (!demoGateEnabled && mode === "register" && !name.trim()) {
      setNotice({ type: "error", text: "请输入你的称呼。" });
      return;
    }
    if (!demoGateEnabled && password.length < 8) {
      setNotice({ type: "error", text: "密码至少需要 8 位字符。" });
      return;
    }
    setBusy(true);
    try {
      if (demoGateEnabled) {
        const response = await fetch("/api/demo-auth", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: normalizedEmail, name: name.trim(), accessCode: password }),
        });
        const result = await response.json().catch(() => ({})) as { error?: string; user?: { email?: string; name?: string } };
        if (!response.ok) {
          setNotice({ type: "error", text: result.error || "暂时无法验证体验资格，请稍后重试。" });
          return;
        }
        const sessionEmail = result.user?.email || normalizedEmail;
        const sessionName = result.user?.name || sessionEmail.split("@")[0];
        window.localStorage.setItem(currentLocalUserStorageKey, JSON.stringify({ id: localAccountId(sessionEmail), email: sessionEmail, name: sessionName }));
        setNotice({ type: "success", text: "验证成功，正在进入体验版…" });
        window.setTimeout(() => window.location.assign("/"), 180);
        return;
      }
      const users = readUsers();
      const passwordHash = await hashPassword(password);
      const existing = users.find((user) => user.email === normalizedEmail);
      if (mode === "register") {
        if (existing) {
          setNotice({ type: "error", text: "这个邮箱已经注册，请直接登录。" });
          return;
        }
        const user: LocalUser = { id: localAccountId(normalizedEmail), email: normalizedEmail, name: name.trim(), passwordHash, createdAt: new Date().toISOString() };
        window.localStorage.setItem(localUsersStorageKey, JSON.stringify([...users, user]));
        window.localStorage.setItem(currentLocalUserStorageKey, JSON.stringify({ id: user.id, email: user.email, name: user.name }));
        setNotice({ type: "success", text: "注册成功，正在进入知径工作台…" });
        window.setTimeout(() => window.location.assign("/"), 280);
        return;
      }
      if (!existing || existing.passwordHash !== passwordHash) {
        setNotice({ type: "error", text: "邮箱或密码不正确，请检查后重试。" });
        return;
      }
      window.localStorage.setItem(currentLocalUserStorageKey, JSON.stringify({ id: existing.id, email: existing.email, name: existing.name }));
      setNotice({ type: "success", text: "登录成功，正在进入知径工作台…" });
      window.setTimeout(() => window.location.assign("/"), 280);
    } catch {
      setNotice({ type: "error", text: "账户存储暂时不可用，请检查浏览器隐私设置。" });
    } finally {
      setBusy(false);
    }
  };

  return <main className="login-showcase-page">
    <section className="showcase-hero" aria-label="知径产品介绍">
      <HeroKnowledgeField />
      <div className="showcase-hero-scrim" aria-hidden="true" />
      <header className="showcase-nav-wrap">
        <nav className="showcase-nav showcase-glass" aria-label="产品导航">
          <BrandLogo variant="horizontal" alt="知径" size={126} priority />
          <div className="showcase-nav-links" role="tablist" aria-label="产品介绍栏目">
            {showcaseTabs.map((tab) => <button id={`showcase-tab-${tab.id}`} key={tab.id} type="button" role="tab" aria-selected={activeShowcase === tab.id} aria-controls="showcase-panel" className={activeShowcase === tab.id ? "active" : ""} onClick={() => setActiveShowcase(tab.id)}>{tab.label}</button>)}
          </div>
          <div className="showcase-nav-actions"><button type="button" className="showcase-glass showcase-nav-enter" onClick={openAuth}>进入知径</button></div>
        </nav>
      </header>
      <div className="showcase-stage">
        <AnimatePresence mode="wait" initial={false}>
          <motion.section id="showcase-panel" key={activeShowcase} role="tabpanel" aria-labelledby={`showcase-tab-${activeShowcase}`} className={`showcase-switch-panel showcase-switch-panel-${activeShowcase}`} initial={{ opacity: 0, y: 24, filter: "blur(8px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -18, filter: "blur(6px)" }} transition={{ duration: reduceMotion ? 0 : .42, ease: [.22, 1, .36, 1] }}>
            {activeShowcase === "product" && <>
              <p className="showcase-section-kicker"><span aria-hidden="true"><Sparkle size={15} weight="fill" /></span>让知识形成路径</p>
              <h1>准备好让知识<br />开始生长了吗？</h1>
              <p className="showcase-hero-description">知径把历史对话、知识节点和关联结构连接起来，让每一次学习都能够被整理、理解与继续使用。</p>
              <button type="button" className="showcase-glass showcase-hero-enter" onClick={openAuth} aria-label="进入知径">
                <span className="showcase-enter-orbit" aria-hidden="true"><Sparkle size={17} weight="fill" /></span>
                <strong>进入知径</strong>
                <i aria-hidden="true"><ArrowRight size={22} weight="bold" /></i>
              </button>
            </>}
            {activeShowcase === "features" && <>
              <p className="showcase-section-kicker"><span aria-hidden="true"><Graph size={15} weight="bold" /></span>核心功能</p>
              <h2>从一次对话，到一张持续生长的知识图谱</h2>
              <div className="showcase-feature-cards">
                <article className="showcase-glass"><BookOpen size={24} /><strong>消化历史对话</strong><span>筛选值得留下的概念，由你确认后增量写入。</span></article>
                <article className="showcase-glass"><Graph size={24} /><strong>编辑知识图谱</strong><span>在列表与图谱之间切换，维护节点、层级和关联。</span></article>
                <article className="showcase-glass"><Sparkle size={24} /><strong>保留知识上下文</strong><span>知识文档、关联节点与归档对话始终可以回溯。</span></article>
              </div>
            </>}
            {activeShowcase === "philosophy" && <>
              <p className="showcase-section-kicker"><span aria-hidden="true"><Sparkle size={15} weight="fill" /></span>产品理念</p>
              <h2>AI 负责整理，<br />你始终保留判断。</h2>
              <div className="showcase-principles"><p><strong>先确认，再写入</strong><span>知识图谱不被自动生成的噪声淹没，每一次变化都清楚可见。</span></p><p><strong>结构可以持续修改</strong><span>一个知识点可以拥有多个关联，路径不是固定答案，而是持续生长的理解。</span></p></div>
            </>}
            {activeShowcase === "about" && <>
              <p className="showcase-section-kicker"><span aria-hidden="true"><BookOpen size={15} weight="bold" /></span>关于知径</p>
              <h2>让每一次学习，<br />都有迹可循。</h2>
              <p className="showcase-about-copy">知径是一套面向长期学习的 AI 知识工作台。它不替你决定什么值得记住，而是帮助你把散落在对话中的理解，整理成属于自己的知识路径。</p>
              <div className="showcase-about-tags"><span>本地优先</span><span>结构可编辑</span><span>过程可回溯</span></div>
            </>}
          </motion.section>
        </AnimatePresence>
      </div>
    </section>

    <AnimatePresence>
      {authOpen && <motion.div ref={authStageRef} className="auth-stage" role="dialog" aria-modal="true" aria-labelledby="auth-title" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : .32, ease: "easeOut" }}>
        <motion.button type="button" tabIndex={-1} className="auth-stage-backdrop" aria-label="关闭登录面板" initial={{ opacity: 0, backdropFilter: "blur(0px) saturate(100%)" }} animate={{ opacity: 1, backdropFilter: "blur(1px) saturate(96%)" }} exit={{ opacity: 0, backdropFilter: "blur(0px) saturate(100%)" }} transition={{ duration: reduceMotion ? 0 : .46, ease: "easeOut" }} onClick={closeAuth} />
        <motion.div className="auth-stage-transition-layer" aria-hidden="true" initial={{ opacity: 0, scale: .78, x: 150 }} animate={{ opacity: .7, scale: 1, x: 0 }} exit={{ opacity: 0, scale: 1.06, x: 110 }} transition={{ duration: reduceMotion ? 0 : .62, ease: [.16, 1, .3, 1] }} />
        <motion.div className="auth-stage-shell" initial={{ opacity: 0, x: "100%", filter: "blur(7px)" }} animate={{ opacity: 1, x: 0, filter: "blur(0px)" }} exit={{ opacity: 0, x: "100%", filter: "blur(5px)" }} transition={{ duration: reduceMotion ? 0 : .58, ease: [.16, 1, .3, 1] }}>
          <motion.header className="auth-stage-header" initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: reduceMotion ? 0 : .38, delay: reduceMotion ? 0 : .16 }}><BrandLogo variant="horizontal" alt="知径" size={132} priority /><button type="button" onClick={closeAuth}><ArrowLeft size={17} />返回产品介绍</button></motion.header>
          <motion.div className="auth-stage-layout" initial={{ opacity: 0, x: 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} transition={{ duration: reduceMotion ? 0 : .45, delay: reduceMotion ? 0 : .2, ease: [.22, 1, .36, 1] }}>
            <section className="auth-card showcase-glass">
              <h1 id="auth-title">{demoGateEnabled ? "进入知径体验版" : mode === "login" ? "欢迎回到知径" : "创建你的知径账户"}</h1>
              <p>{demoGateEnabled ? "填写邮箱和体验码即可进入，体验数据保存在当前浏览器。" : "登录后继续管理你的知识图谱与学习对话。"}</p>
              {!demoGateEnabled && mode === "login" && <div className="login-test-hint"><strong>测试账户</strong><span>用户名：test · 邮箱：test@example.com · 密码：12345678</span></div>}
              {!demoGateEnabled && <div className="auth-mode-switch" role="tablist" aria-label="登录或注册"><button role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}><UserCircle size={15} />登录</button><button role="tab" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => switchMode("register")}><UserPlus size={15} />注册</button></div>}
              <form onSubmit={submitAuth} noValidate>
                {(demoGateEnabled || mode === "register") && <label>{demoGateEnabled ? "你的称呼（选填）" : "你的称呼"}<input value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：杨工" autoComplete="name" required={!demoGateEnabled} /></label>}
                <label>邮箱<input ref={emailInputRef} type="email" name="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" autoComplete="email" required /></label>
                <label>{demoGateEnabled ? "体验码" : "密码"}<input type="password" name="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={demoGateEnabled ? "请输入邀请体验码" : "至少 8 位字符"} autoComplete="current-password" minLength={demoGateEnabled ? 1 : 8} required /></label>
                <button type="submit" className="login-submit primary-sweep-action motion-sweep motion-sweep-primary" disabled={busy}><span><LockKey size={17} weight="bold" />{busy ? "处理中…" : demoGateEnabled ? "验证并进入" : mode === "login" ? "登录" : "注册并进入"}<ArrowRight size={17} /></span></button>
              </form>
              <p className={`login-notice ${notice?.type ?? ""}`} role="status">{notice && (notice.type === "success" ? <CheckCircle size={15} weight="fill" /> : <WarningCircle size={15} weight="fill" />)}{notice?.text}</p>
              {!demoGateEnabled && <div className="login-demo-link"><span>{mode === "login" ? "还没有账户？" : "已经有账户？"}</span><button type="button" onClick={() => switchMode(mode === "login" ? "register" : "login")}>{mode === "login" ? "立即注册" : "返回登录"}<ArrowRight size={15} /></button></div>}
            </section>
          </motion.div>
        </motion.div>
      </motion.div>}
    </AnimatePresence>
  </main>;
}

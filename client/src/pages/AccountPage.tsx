import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { User } from "../../../shared/types";
import { api } from "../api/client";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useAppConfig, useSession, useSetSession } from "../hooks/useSession";
import { formatRelative } from "../lib/format";
import styles from "./AccountPage.module.css";

const DISCORD_STATUS: Record<string, { ok: boolean; text: string }> = {
  linked: { ok: true, text: "Discord account connected." },
  cancelled: { ok: false, text: "Discord connection was cancelled." },
  "invalid-state": { ok: false, text: "That Discord link expired. Please try connecting again." },
  error: { ok: false, text: "Discord didn't accept the connection. Please try again." },
  "signed-out": { ok: false, text: "Sign in first, then connect Discord." },
};

/** Only follow same-site paths after sign-in, never an absolute URL from the query string. */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/account";
}

function AuthForm() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setSession = useSetSession();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");

  const submit = useMutation({
    mutationFn: () =>
      mode === "login" ? api.login({ email, password }) : api.register({ email, password, displayName }),
    onSuccess: (user) => {
      setSession(user);
      navigate(safeNext(params.get("next")), { replace: true });
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit.mutate();
  };

  return (
    <div className={styles.authWrap}>
      <div className={`panel ${styles.auth}`}>
        <div className="segmented" role="group" aria-label="Account action">
          <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")}>
            Sign in
          </button>
          <button type="button" aria-pressed={mode === "register"} onClick={() => setMode("register")}>
            Create account
          </button>
        </div>
        <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="secondary">
          {mode === "login"
            ? "Sign in to see your wishlist and alert settings."
            : "Save games to a wishlist and get a Discord message when they go on sale."}
        </p>
        <form onSubmit={onSubmit} className={styles.form}>
          {mode === "register" && (
            <div className="field">
              <label htmlFor="displayName">Display name</label>
              <input
                id="displayName"
                className="input"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                autoComplete="nickname"
                maxLength={40}
                required
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={mode === "register" ? 8 : undefined}
              required
            />
            {mode === "register" && (
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                At least 8 characters.
              </span>
            )}
          </div>
          {submit.error && <p className="form-error">{submit.error.message}</p>}
          <button type="submit" className="button button-primary" disabled={submit.isPending}>
            {submit.isPending ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
      </div>
    </div>
  );
}

function ProfileSection({ user }: { user: User }) {
  const setSession = useSetSession();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [notifyOnSale, setNotifyOnSale] = useState(user.notifyOnSale);
  const save = useMutation({
    mutationFn: () => api.updateProfile({ displayName, notifyOnSale }),
    onSuccess: setSession,
  });
  const dirty = displayName.trim() !== user.displayName || notifyOnSale !== user.notifyOnSale;

  return (
    <section className="panel">
      <h2 className="panel-title">Profile</h2>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className={styles.row2}>
          <div className="field">
            <label htmlFor="profileName">Display name</label>
            <input
              id="profileName"
              className="input"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              maxLength={40}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="profileEmail">Email</label>
            <input id="profileEmail" className="input" value={user.email} disabled />
          </div>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={notifyOnSale} onChange={(event) => setNotifyOnSale(event.target.checked)} />
          <span>
            Send me a Discord message when a wishlisted game goes on sale
            <span className="muted" style={{ display: "block", fontSize: "0.82rem" }}>
              One message per sale, plus another if the price drops further.
            </span>
          </span>
        </label>
        {save.error && <p className="form-error">{save.error.message}</p>}
        <div>
          <button type="submit" className="button button-primary" disabled={!dirty || save.isPending}>
            {save.isPending ? "Saving…" : "Save changes"}
          </button>
          {save.isSuccess && !dirty && (
            <span className="form-success" style={{ marginLeft: 12 }}>
              Saved
            </span>
          )}
        </div>
      </form>
    </section>
  );
}

function DiscordSection({ user }: { user: User }) {
  const config = useAppConfig();
  const setSession = useSetSession();
  const [params] = useSearchParams();
  const [webhook, setWebhook] = useState("");
  const status = DISCORD_STATUS[params.get("discord") ?? ""];

  const unlink = useMutation({ mutationFn: api.unlinkDiscord, onSuccess: setSession });
  const saveWebhook = useMutation({
    mutationFn: (url: string | null) => api.setWebhook(url),
    onSuccess: (next) => {
      setSession(next);
      setWebhook("");
    },
  });
  const test = useMutation({ mutationFn: api.testDiscord });

  const canTest = (user.discord.linked && config?.discordBotEnabled) || user.discord.webhookConfigured;

  return (
    <section className="panel">
      <h2 className="panel-title">Discord alerts</h2>
      {status && <p className={status.ok ? "form-success" : "form-error"}>{status.text}</p>}

      <div className={styles.option}>
        <div>
          <h3>Direct messages</h3>
          {user.discord.linked ? (
            <p className="secondary">
              Connected as <strong>{user.discord.username}</strong>. Alerts arrive as a DM from the Steam Scout bot.
            </p>
          ) : (
            <p className="secondary">Link your Discord account and the Steam Scout bot will DM you.</p>
          )}
          {config && !config.discordOAuthEnabled && (
            <p className="muted" style={{ fontSize: "0.82rem" }}>
              Account linking isn't configured on this server. Use a webhook below instead.
            </p>
          )}
          {config?.discordOAuthEnabled && !config.discordBotEnabled && user.discord.linked && (
            <p className="muted" style={{ fontSize: "0.82rem" }}>
              This server has no bot token, so DMs can't be sent. Alerts go to your webhook if you add one.
            </p>
          )}
        </div>
        {user.discord.linked ? (
          <button type="button" className="button" onClick={() => unlink.mutate()} disabled={unlink.isPending}>
            Disconnect
          </button>
        ) : (
          config?.discordOAuthEnabled && (
            // A full page navigation, because the server redirects to Discord's consent screen.
            <a href="/api/discord/connect" className={`button ${styles.discordButton}`}>
              Connect Discord
            </a>
          )
        )}
      </div>

      <div className={styles.option}>
        <div style={{ flex: 1 }}>
          <h3>Channel webhook</h3>
          <p className="secondary">
            {user.discord.webhookConfigured
              ? user.discord.linked && config?.discordBotEnabled
                ? "Webhook saved. While your account is linked, alerts go to your DMs instead."
                : "Alerts are posted to your webhook's channel."
              : "Post alerts to a channel in your own server. In Discord, open Server Settings → Integrations → Webhooks, create one, and paste its URL here."}
          </p>
          {!user.discord.webhookConfigured && (
            <form
              className={styles.inline}
              onSubmit={(event) => {
                event.preventDefault();
                saveWebhook.mutate(webhook.trim());
              }}
            >
              <input
                className="input"
                type="url"
                placeholder="https://discord.com/api/webhooks/…"
                value={webhook}
                onChange={(event) => setWebhook(event.target.value)}
                aria-label="Discord webhook URL"
                required
              />
              <button type="submit" className="button" disabled={saveWebhook.isPending}>
                Save
              </button>
            </form>
          )}
          {saveWebhook.error && <p className="form-error">{saveWebhook.error.message}</p>}
        </div>
        {user.discord.webhookConfigured && (
          <button
            type="button"
            className="button"
            onClick={() => saveWebhook.mutate(null)}
            disabled={saveWebhook.isPending}
          >
            Remove
          </button>
        )}
      </div>

      <div className={styles.testRow}>
        <button type="button" className="button" onClick={() => test.mutate()} disabled={!canTest || test.isPending}>
          {test.isPending ? "Sending…" : "Send a test message"}
        </button>
        {test.isSuccess && (
          <span className="form-success">
            Sent. Check your {test.data.channel === "dm" ? "Discord DMs" : "channel"}.
          </span>
        )}
        {test.error && <span className="form-error">{test.error.message}</span>}
      </div>
    </section>
  );
}

function AlertHistory() {
  const { data } = useQuery({ queryKey: ["alerts"], queryFn: api.alerts });
  return (
    <section className="panel">
      <h2 className="panel-title">Recent alerts</h2>
      {!data || data.length === 0 ? (
        <p className="secondary">No alerts yet. They'll show up here when a wishlisted game goes on sale.</p>
      ) : (
        <ul className={styles.alerts}>
          {data.map((alert) => (
            <li key={alert.id}>
              <Link to={`/app/${alert.appid}`}>{alert.message}</Link>
              <span className={alert.delivered ? "muted" : "form-error"}>
                {alert.delivered ? formatRelative(alert.createdAt) : `Not delivered: ${alert.error ?? "unknown error"}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DangerZone() {
  const setSession = useSetSession();
  const navigate = useNavigate();
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      setSession(null);
      navigate("/");
    },
  });
  const remove = useMutation({
    mutationFn: api.deleteAccount,
    onSuccess: () => {
      setSession(null);
      navigate("/");
    },
  });

  return (
    <section className={styles.danger}>
      <button type="button" className="button" onClick={() => logout.mutate()} disabled={logout.isPending}>
        Sign out
      </button>
      <button
        type="button"
        className="button button-ghost button-danger"
        disabled={remove.isPending}
        onClick={() => {
          if (window.confirm("Delete your account, wishlist and alert history? This can't be undone.")) remove.mutate();
        }}
      >
        Delete account
      </button>
    </section>
  );
}

export function AccountPage() {
  const { user, isLoading } = useSession();
  useDocumentTitle(user ? "Account" : "Sign in");

  if (isLoading) return null;
  if (!user) {
    return (
      <div className="container">
        <AuthForm />
      </div>
    );
  }

  return (
    <div className={`container ${styles.page}`}>
      <h1>Account</h1>
      <ProfileSection key={`${user.displayName}-${user.notifyOnSale}`} user={user} />
      <DiscordSection user={user} />
      <AlertHistory />
      <DangerZone />
    </div>
  );
}

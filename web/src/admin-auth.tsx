import { t } from "./i18n";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ArrowRight, Download, Loader2, ShieldCheck } from "lucide-react";
import { api } from "./api";
import { passwordBody, type PasswordParameters } from "./password";

type Configuration = {
  authenticated?: boolean;
  auth_mode: "access" | "totp";
  initialized: boolean;
  setup_available: boolean;
  password_protocol: string;
  password_kdf?: PasswordParameters;
};
type Enrollment = { secret: string; otpauth_uri: string; expires_in: number };

export function NativeAdminForm({
  csrf = "",
  security = false,
  onBusy,
  onFocus,
  onAuthenticated,
}: {
  csrf?: string;
  security?: boolean;
  onBusy?: (value: boolean) => void;
  onFocus?: (value: boolean) => void;
  onAuthenticated?: (csrf: string) => void;
}) {
  const [config, setConfig] = useState<Configuration>();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(false);
  const [recover, setRecover] = useState(false);
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [qr, setQr] = useState("");
  const [codes, setCodes] = useState<string[]>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    let active = true;
    api<Configuration>("/auth-config")
      .then((value) => {
        if (!active) return;
        if (!security && value.authenticated) {
          location.replace("/admin");
          return;
        }
        setConfig(value);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [security]);
  useEffect(() => {
    onBusy?.(busy);
  }, [busy, onBusy]);
  useEffect(() => {
    if (!enrollment) return;
    let active = true;
    QRCode.toDataURL(enrollment.otpauth_uri, {
      width: 240,
      margin: 4,
      errorCorrectionLevel: "M",
    })
      .then((value) => {
        if (active) setQr(value);
      })
      .catch(() => {
        if (active) setError("二维码生成失败，可使用下方密钥手动绑定。");
      });
    const timer = setTimeout(() => {
      setEnrollment(undefined);
      setQr("");
      setCode("");
      setError("绑定已过期，请重新开始。");
    }, enrollment.expires_in * 1000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [enrollment]);

  const setup = config?.auth_mode === "totp" && !config.initialized;
  function enterAdministration() {
    setAuthenticated(true);
    setPassword("");
    setConfirmation("");
    setSetupToken("");
    setCode("");
    location.replace("/admin");
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!config || busy) return;
    setBusy(true);
    setError("");
    let loginAttempted = false;
    try {
      if (enrollment) {
        const result = await api<{ recovery_codes: string[]; csrf: string }>(
          "/auth/confirm",
          { method: "POST", body: JSON.stringify({ code }) },
        );
        setEnrollment(undefined);
        setQr("");
        setCode("");
        setCodes(result.recovery_codes);
        onAuthenticated?.(result.csrf);
      } else {
        if (setup && (password.length < 12 || password !== confirmation))
          throw new Error("请设置至少 12 位密码，并确认两次输入一致。");
        const proof = await passwordBody(
          password,
          config.password_protocol,
          config.password_kdf?.salt,
          config.password_kdf,
        );
        const action = setup
          ? "setup"
          : recover
            ? "recover"
            : security
              ? "enroll"
              : "login";
        loginAttempted = action === "login";
        const result = await api<Enrollment>(
          `/auth/${action}`,
          {
            method: "POST",
            body: JSON.stringify({
              ...proof,
              ...(loginAttempted && remember && { remember_device: true }),
              ...(setup
                ? { setup_token: setupToken }
                : recover
                  ? { recovery_code: code }
                  : { code }),
            }),
          },
          csrf,
        );
        setPassword("");
        setConfirmation("");
        setSetupToken("");
        setCode("");
        if (action === "login") enterAdministration();
        else setEnrollment(result);
      }
    } catch (e) {
      if (loginAttempted) {
        // The login cookie can arrive even when the response body is lost or
        // stalls. Reconcile before asking for another TOTP code, which may
        // already have been consumed by the successful first request.
        try {
          const session = await api<{ csrf: string }>("/auth/session", {
            signal: AbortSignal.timeout(5_000),
          });
          if (session.csrf) {
            enterAdministration();
            return;
          }
        } catch {
          /* The original error remains actionable. */
        }
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function downloadCodes() {
    if (!codes) return;
    const url = URL.createObjectURL(
      new Blob(
        [
          t(
            "Parcel 管理员恢复码\n{0}\n\n每个恢复码仅可使用一次，需要同时输入管理员密码。\n重新绑定认证器后，旧恢复码全部失效。请离线妥善保存。\n\n{1}\n",
            location.origin,
            codes.join("\n"),
          ),
        ],
        { type: "text/plain;charset=utf-8" },
      ),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "parcel-recovery-codes.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (authenticated)
    return (
      <>
        <h1>{t("登录成功")}</h1>
        <p className="muted">
          {t("正在进入管理页面。若页面未跳转，可使用下方链接。")}
        </p>
        <a className="button primary full" href="/admin">
          {t("进入管理页面")}
          <ArrowRight size={18} aria-hidden="true" />
        </a>
      </>
    );

  if (!config)
    return (
      <>
        <h1>{t("管理员登录")}</h1>
        <p className="muted" role="status">
          {t(error) || t("正在加载登录设置…")}
        </p>
        {error && (
          <button
            className="button secondary"
            onClick={() => location.reload()}
          >
            {t("重新加载")}
          </button>
        )}
      </>
    );
  if (config.auth_mode === "access")
    return (
      <>
        <h1>{t("让文件轻装上路。")}</h1>
        <p className="muted">{t("验证管理员身份后，上传文件并管理分享。")}</p>
        <a className="button primary full" href="/admin">
          {t("进入管理页面")}
          <ArrowRight size={18} aria-hidden="true" />
        </a>
      </>
    );
  if (codes)
    return (
      <>
        <h1>{t("保存恢复码")}</h1>
        <p className="muted">
          {t("认证器已绑定。丢失手机时，使用管理员密码和恢复码重新绑定。")}
        </p>
        <p className="note">
          {t("恢复码仅显示这一次。每个只能使用一次，请保存在安全的位置。")}
        </p>
        <ul className="recovery-codes" aria-label={t("一次性恢复码")}>
          {codes.map((value) => (
            <li key={value}>
              <code>{value}</code>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="button secondary full"
          onClick={downloadCodes}
        >
          <Download size={18} aria-hidden="true" />
          {t("下载恢复码")}
        </button>
        <label className="auth-checkbox">
          <input
            type="checkbox"
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
          />
          {t("我已安全保存恢复码")}
        </label>
        <button
          className="button primary full"
          disabled={!saved}
          onClick={() => {
            setCodes(undefined);
            location.assign("/admin");
          }}
        >
          {t("进入管理页面")}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </>
    );
  const codeHelp =
    recover && !enrollment
      ? t("确认新认证器后，该恢复码和其余旧恢复码都会失效。")
      : security || enrollment
        ? t("使用认证器当前显示的 6 位数字。若刚刚用过，请等待下一次更新。")
        : undefined;
  return (
    <>
      <h1>
        {enrollment
          ? t("扫码绑定认证器")
          : setup
            ? t("设置管理员登录")
            : recover
              ? t("恢复认证器")
              : security
                ? t("更换认证器")
                : t("管理员登录")}
      </h1>
      <p className="muted">
        {enrollment
          ? t("用认证器扫描二维码，再输入生成的 6 位动态验证码。")
          : setup
            ? t("输入初始化密钥并设置密码，然后绑定认证器。")
            : recover
              ? t("输入管理员密码和一个未使用的恢复码，重新绑定认证器。")
              : security
                ? t(
                    "验证密码和当前动态码后，绑定新的认证器。完成后其他登录和旧恢复码都会失效。",
                  )
                : t("输入管理员密码和认证器中的动态验证码。")}
      </p>
      {setup && !config.setup_available ? (
        <p className="alert" role="alert">
          {t("请先在部署设置中配置管理员初始化密钥，再刷新此页。")}
        </p>
      ) : (
        <form
          onSubmit={submit}
          aria-busy={busy}
          onFocus={() => onFocus?.(true)}
          onBlur={() => onFocus?.(false)}
        >
          {enrollment ? (
            <>
              <div className="totp-qr">
                {qr ? (
                  <img
                    src={qr}
                    width="240"
                    height="240"
                    alt={t("使用认证器扫描此二维码绑定 Parcel")}
                  />
                ) : (
                  <span role="status">{t("正在生成二维码…")}</span>
                )}
              </div>
              <details className="totp-secret">
                <summary>{t("无法扫码？手动输入密钥")}</summary>
                <p>
                  {t(
                    "账户：Parcel 管理员；类型：基于时间；6 位数字，每 30 秒更新。",
                  )}
                </p>
                <code>{enrollment.secret}</code>
              </details>
              <p className="note">
                {t(
                  "请在 10 分钟内完成。二维码和密钥可生成登录验证码，请勿分享。",
                )}
              </p>
            </>
          ) : (
            <>
              {setup && (
                <>
                  <label htmlFor="admin-setup-token">{t("初始化密钥")}</label>
                  <input
                    id="admin-setup-token"
                    type="password"
                    autoComplete="off"
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    disabled={busy}
                    required
                  />
                </>
              )}
              <label htmlFor="admin-password">{t("管理员密码")}</label>
              <input
                id="admin-password"
                name="password"
                type="password"
                autoComplete={setup ? "new-password" : "current-password"}
                minLength={setup ? 12 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                required
              />
              {setup && (
                <>
                  <label htmlFor="admin-password-confirm">
                    {t("确认密码")}
                  </label>
                  <input
                    id="admin-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    disabled={busy}
                    required
                  />
                </>
              )}
            </>
          )}
          {(!setup || enrollment) && (
            <>
              <label htmlFor="admin-code">
                {recover && !enrollment ? t("恢复码") : t("动态验证码")}
              </label>
              <input
                id="admin-code"
                name="code"
                className={recover && !enrollment ? "" : "totp-code"}
                type="text"
                inputMode={recover && !enrollment ? "text" : "numeric"}
                autoComplete={recover && !enrollment ? "off" : "one-time-code"}
                pattern={recover && !enrollment ? undefined : "[0-9]{6}"}
                maxLength={recover && !enrollment ? 64 : 6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={busy}
                required
                aria-describedby={codeHelp ? "admin-code-help" : undefined}
              />
              {codeHelp && (
                <p id="admin-code-help" className="note">
                  {codeHelp}
                </p>
              )}
            </>
          )}
          {!setup && !recover && !security && !enrollment && (
            <label className="auth-checkbox">
              <input
                type="checkbox"
                checked={remember}
                disabled={busy}
                onChange={(event) => setRemember(event.target.checked)}
              />
              {t("记住此设备 30 天，使用时自动续期，最长 90 天")}
            </label>
          )}
          {error && (
            <div className="alert" role="alert">
              {t(error)}
            </div>
          )}
          <button className="button primary full" disabled={busy}>
            {busy ? (
              <Loader2 size={18} className="spin" aria-hidden="true" />
            ) : (
              <ArrowRight size={18} aria-hidden="true" />
            )}
            {busy
              ? t("正在验证…")
              : enrollment
                ? t("确认绑定")
                : setup || recover || security
                  ? t("继续绑定认证器")
                  : t("登录 Parcel")}
          </button>
        </form>
      )}
      {!setup && !enrollment && !security && (
        <button
          type="button"
          className="text-button auth-recover"
          disabled={busy}
          onClick={() => {
            setRecover(!recover);
            setCode("");
            setError("");
          }}
        >
          {recover ? t("返回动态验证码登录") : t("无法使用认证器？使用恢复码")}
        </button>
      )}
      {enrollment && (
        <button
          type="button"
          className="text-button auth-recover"
          disabled={busy}
          onClick={() => {
            setEnrollment(undefined);
            setCode("");
            setQr("");
            setError("");
          }}
        >
          {t("重新开始绑定")}
        </button>
      )}
      <p className="note">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>{t("密码与认证器双重验证。")}</span>
      </p>
    </>
  );
}

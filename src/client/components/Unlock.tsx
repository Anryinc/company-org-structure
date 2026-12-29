import { useState, type FormEvent } from "react";
import { DEMO_PASSPHRASE } from "../../data/demo.js";

export function UnlockScreen({
  busy,
  error,
  onUnlock,
}: {
  busy: boolean;
  error: string | null;
  onUnlock: (passphrase: string, remember: boolean) => Promise<void>;
}) {
  const [passphrase, setPassphrase] = useState("");
  const [remember, setRemember] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await onUnlock(passphrase, remember);
  }

  return (
    <div className="unlock">
      <div className="unlock-card">
        <p className="badge">Защищённый канал</p>
        <div className="unlock-brand">
          <span className="mark" aria-hidden="true" />
          <div>
            <p className="kicker">Finframe · Оргструктура</p>
            <h1>Вход в справочник</h1>
          </div>
        </div>
        <p className="lead">
          Данные сотрудников зашифрованы. Введите общую парольную фразу компании, чтобы открыть схему. Расшифрованные
          карточки остаются только в памяти этой вкладки.
        </p>
        <form onSubmit={submit}>
          <label>
            Парольная фраза
            <input
              data-testid="unlock-passphrase"
              type="password"
              value={passphrase}
              onChange={(event) => setPassphrase(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              data-testid="unlock-remember"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            Запомнить на этом устройстве
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="primary wide" data-testid="unlock-submit" disabled={busy}>
            {busy ? "Проверяем ключ…" : "Открыть справочник"}
          </button>
        </form>
        <p className="hint">
          Демо-фраза для проверки: <code>{DEMO_PASSPHRASE}</code>. После загрузки реальных данных смените её в админке.
        </p>
      </div>
    </div>
  );
}

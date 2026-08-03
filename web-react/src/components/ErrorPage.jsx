import { ErrorIcon } from "./icons";

export default function ErrorPage({ onRetry }) {
  return (
    <div className="error-page">
      <div className="error-content">
        <div className="error-icon-wrapper">
          <ErrorIcon size={80} color="var(--accent)" strokeWidth={1.5} />
        </div>
        <h2>服务器连接失败</h2>
        <p>无法连接到后端服务，请检查服务是否已启动</p>
        <div className="error-info">
          <div className="error-info-item">
            <span className="error-label">后端地址:</span>
            <span className="error-value">
              {typeof window !== "undefined" ? window.location.origin : "服务地址"}
            </span>
          </div>
          <div className="error-info-item">
            <span className="error-label">错误原因:</span>
            <span className="error-value">网络请求失败</span>
          </div>
        </div>
        <button className="retry-btn" onClick={onRetry}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="23 4 23 10 17 10" />
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
          </svg>
          重新连接
        </button>
      </div>
    </div>
  );
}

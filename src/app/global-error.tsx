"use client";

// Last-resort error page (the root layout itself failed). It must render its own
// <html> and cannot rely on the app's CSS, so styles are inline.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#090b0f", color: "#e8eaf0", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ textAlign: "center", padding: 24 }}>
          <title>Room Reserve — error</title>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ color: "#8b93a5", margin: "0 0 24px" }}>Please try again in a moment.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{ background: "#00babc", color: "#032a2b", border: 0, borderRadius: 12, padding: "10px 18px", fontWeight: 600, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

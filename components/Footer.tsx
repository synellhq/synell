export default function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="wrap py-6 text-muted break-words">
        <p>(c) 2026 Synell</p>
        <a
          href="/cookies"
          data-cookie-settings
          className="inline-flex items-center min-h-11 text-muted underline hover:text-ink"
        >
          Cookie settings
        </a>
      </div>
    </footer>
  );
}

// The transaction ledger's card, the home page's standard (Gary, 2026-12-02): an
// optional club strip, the list of moves, and a "more" door as its footer bar. Shell
// only. Each page keeps its own paging and copy: the home ledger reads date windows
// (OffseasonLead.jsx), a club's page reads its cursor (TeamTransactionsPage.jsx).
export function LedgerCard({ className = '', strip = null, listRef, listStyle, children, more, onMore, busy = false }) {
  return (
    <div className={`oseason__ledger ${className}`.trim()}>
      {strip}
      <ul className="oseason__list" ref={listRef} style={listStyle}>
        {children}
      </ul>
      {more && (
        <button type="button" className="door door--boxed door--bar oseason__door" onClick={onMore} disabled={busy}>
          {more}
        </button>
      )}
    </div>
  )
}

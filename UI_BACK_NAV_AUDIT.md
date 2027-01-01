# EveFind UI / Back Navigation Recheck

- Browser/Android back navigation now uses `history.pushState` for view changes and `popstate` to restore the previous view.
- Initial route does not create a duplicate history entry.
- The three promotional UI images are inside the Home view, before the footer; they are no longer rendered after `</html>`.
- Removed the literal escaped newline that was visible below the footer.
- The promotional cards are not independent views and therefore do not leak into Find/Plans/About pages.
- Rechecked 12 UI image assets referenced by the Home page.
- `node --check script.js`: PASS
- `node --check server.js`: PASS
- HTML placement/stray-markup checks: PASS

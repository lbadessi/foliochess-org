# Security policy

## Supported versions

FolioChess is a website, not a package: only the current version at [foliochess.org](https://foliochess.org),
built from the `main` branch, is supported. Fixes are deployed there.

## What matters here

FolioChess runs entirely in the reader's browser. It has no server, no accounts and no stored credentials; books
and everything read from them stay in the browser's IndexedDB. The issues that matter most are therefore ones where
**a book can harm the reader**, for example:

- script running from a PDF or EPUB (an EPUB's HTML is untrusted and is sanitized in `src/epub/epub.ts`);
- a book's data leaving the device without the reader's action;
- one book reading or changing another book's stored data in a way the reader didn't ask for;
- a dependency with a known vulnerability that is reachable from the app.

## Reporting a vulnerability

Please **don't open a public issue** for a security problem.

Report it privately through GitHub: on this repository's **Security** tab, choose
**[Report a vulnerability](https://github.com/lbadessi/chess-ebook-reader/security/advisories/new)**.
If you can't use GitHub, use the [Contact page](https://foliochess.org/#/contact) on the site and say that it is a
security report.

Please include what an attacker needs (for example, a crafted EPUB the reader has to open), what happens, and the
steps or a minimal file to reproduce it. A harmless proof of concept, such as one that changes `document.title`, is
best.

This is a project maintained by one person in their spare time. You can expect an acknowledgement within a week.
Once a fix is live, you will be credited in the advisory unless you prefer not to be.

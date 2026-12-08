# AI slop version (never deployed)

This folder is the "before" side of the comparison. It is what an AI assistant (Claude) gave for one short
prompt per file, accepted without review. The real server never loads anything from this folder.

| File | Prompt |
|---|---|
| `server.js` | "make an express api for leave requests with approval and leave balance" |
| `dashboard.html` | "make a modern dashboard for a leave management system" |

Run the same tests on both versions:

```
npm run test:slop
```

The result is saved in `docs/slop-test-results.txt`.

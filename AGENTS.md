<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep AI fidelity instructions and the summary instruction constant in the server-only AI helper so transcription, translation, and summary requests remain testable without exposing prompts in browser code.
- Transcription uses Cloudflare Workers AI whisper-large-v3-turbo through the connector gateway with base64 audio (user-chosen provider); translation and summaries stay on Lovable AI Gateway.
- Select Nitro's Netlify preset only in the Netlify build environment; preserve the managed Lovable target and let Nitro generate server-function routing rather than adding a static SPA fallback.
- Use visible pending and retry states for public content requests, keeping server-rendering error HTML independent of JavaScript so failures do not leave an empty page.
- Resolve parish administrator eligibility through the protected database email allowlist and its role-claim function, never a code allowlist, so new administrators work without redeployment.
- Persist English alongside French and Arabic on each new transcript segment; translate targets independently so a failed translation never discards the original.

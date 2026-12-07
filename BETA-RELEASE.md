# Beta release policy

Use the fixed public origin `https://wb0801-shuttle-beta.github.io` and keep the game PWA under `/preview/beta/`.

Routine UI, Game Feel, feature and bug-fix updates can be deployed after testing the affected player paths. Dispatch `Publish Shuttle Dynasty Beta` with the candidate `SITE-SHA256SUMS.txt` hash. The `approved_index_sha256` input carries an integrity value. Verify HTTPS, the deployed bytes and affected paths after release. Keep the previous deployment available for rollback.

Publish interactive design prototypes at a separate path. Label them as design prototypes and isolate them from gameplay storage and the game Service Worker. Include a return link to the Beta game. Keep internal work files, credentials and test saves outside the public artifact.

## Cleared assets

- The producer authorizes long-term public distribution in Shuttle Dynasty production and Beta of the V3.1.1 project logo `logo.svg` (SHA-256 `b5b02a49e191136509e4e38bd283d1258f85bc2dea033d2e6619c1b8345a2409`) and cover `home-hero.webp` (SHA-256 `3ea174588ccd8eafed73c36dc2c93dd5abfe5770028652b674ac6f2682c868f5`). The confirmation was recorded on 2026-12-07.
- The previously cleared Beta assets include the ART-K1.3 project-original pixel characters, heads, kit, rackets, V01/V02 crests and corresponding registry, plus the existing Beta install icons. Preserve the existing ChatGPT and Google Gemini assistance attribution and source records.
- Keep the previously verified Kokoro `af_heart` and `zf_xiaobei` Beta recordings and their existing licence and provenance files. The scope of the prior check covers those specific generated recordings and their referee use. Existing project-authored procedural sound is also cleared for reuse.

Reuse these assets in their cleared scope. Verify new or unknown third-party material before publication and retain attribution and applicable licences. Escalate unresolved rights, material save risks, or production website changes to the producer. Avoid rerunning unrelated historical suites.

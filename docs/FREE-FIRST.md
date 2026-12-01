# Zero-cost and no-new-account policy

This is a mandatory product constraint for Chat.

## Non-negotiable requirements

- Prefer free and open-source software with licenses suitable for the project.
- Do not introduce paid SaaS, paid SDKs, usage-billed APIs, or services that require the user to create another account or supply an API key.
- Prefer local development and self-hosted infrastructure that can run on the user's own hardware.
- Do not make a feature depend on a third-party account, secret, billing profile, or API key without first documenting that it violates this policy. Do not silently add such a dependency.
- Never claim a hosted service is free forever. Free tiers can change, impose quotas, require accounts, or require payment details.
- Do not put credentials, tokens, private keys, or personal data in source control.

## Preferred implementation order

1. Built-in platform capabilities and maintained open-source libraries.
2. Local/self-hosted components using Docker Compose and documented setup.
3. Existing GitHub repository automation where available without adding another vendor account.
4. Optional external integrations only when genuinely usable without new user setup; keep them disabled by default and provide a self-hosted alternative.

## Current architecture consequences

- PostgreSQL, Redis and MinIO run locally through Docker Compose.
- The API and Flutter client must remain usable without Firebase credentials.
- Firebase Cloud Messaging is not a default dependency for working push delivery: its current sender requires a Firebase project/service account and the native client requires Firebase configuration. Keep this integration optional and disabled unless the user explicitly changes the no-account rule. Investigate self-hosted push options, while clearly documenting platform restrictions.
- Hosted LiveKit is not the default. Prefer a self-hosted WebRTC/SFU path only if it can be run and maintained without a paid account or key.
- S3-compatible media storage should use the local MinIO service in development; no cloud storage account is assumed.
- Production hosting is not promised to be free. Document self-hosting on hardware the user controls and the network, domain, electricity, backup and bandwidth trade-offs.
- E2EE must use a maintained, independently reviewed implementation with compatible licensing. Free-of-charge alone is not enough; do not invent cryptography or accept an unsuitable copyleft license without review.

## Acceptance checklist for every new dependency/integration

- Is it free to use for this project's intended deployment?
- Is its license compatible with distribution and commercial use?
- Does it require an external account, API key, billing profile, or payment card?
- Can the feature run locally or self-hosted instead?
- Does it send user data to a third party?
- What are its platform limitations and ongoing operating costs?

If any answer conflicts with the user's constraints, do not make it a required dependency. Explain the limitation and choose the closest safe alternative.

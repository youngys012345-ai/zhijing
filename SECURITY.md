# Security Policy

## Supported versions

Zhijing is currently a public-preview project. Security fixes are applied to the latest code on the default branch and, after versioned releases begin, to the latest release line only.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability or include real credentials, private conversations, or personal documents in a report.

Use GitHub's **Report a vulnerability** action in the repository Security tab. If private vulnerability reporting is not yet enabled, contact the repository owner through the contact method listed on their GitHub profile and share only enough information to establish a private reporting channel.

A useful report includes:

- the affected component and version or commit;
- reproducible steps or a minimal proof of concept;
- the expected and observed behavior;
- the likely impact and required preconditions;
- suggested mitigations, if known.

Maintainers should acknowledge a valid private report within five business days and provide a remediation or coordination update within ten business days. These are response targets, not a guarantee of resolution time.

## Current security boundary

The public-preview build is intended for local evaluation and controlled demos. It is not yet a production multi-tenant service. In particular:

- browser-local accounts are not equivalent to server-side authentication;
- users must provide their own model credentials unless a controlled demo is configured;
- shared demo credentials require persistent rate limiting and audit controls before public production use;
- uploaded documents and conversation history may contain sensitive information and must not be used as public test data.

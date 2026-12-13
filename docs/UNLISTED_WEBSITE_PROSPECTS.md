# Businesses without website listings

The research engine can include businesses whose discovery-provider records do not contain a website URL by creating a research run with `website_required: false`.

A missing URL is stored as `website_status = not_listed`. It is not proof that the business has no website. The system records a low-confidence opportunity to verify the online presence and only then consider a website-development proposal.

## API

- `GET /api/companies/without-website?limit=100` lists businesses without a listed website URL.
- `POST /api/research/runs` accepts `website_required: false` to include these records.
- The run statistics include `businesses_without_website`.

## Proposal safety

Proposal generation must distinguish a website that is confirmed absent from a website URL that was simply missing from a discovery record. Do not state that a company has no website unless a human or sufficiently reliable verification process has confirmed it.

## Follow-up implementation

The next steps are to enrich public social profiles and verified contact channels, add a human website-presence review action, and test proposal generation and outreach for these prospects end to end.

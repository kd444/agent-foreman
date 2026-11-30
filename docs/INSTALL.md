# Install Agent Foreman

You need a Jira Cloud site where you are an admin. Any free site works.

## 1. Install

Open the installation link, choose **Jira** and your site, then **Install**:

https://developer.atlassian.com/console/install/84dc554b-9ad6-4e19-a05c-89cf0a2be268?signature=AYABeHPBIaWYBKFobJtM%2B%2BAlceQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBCqPxGd4496BYOK8AHHvqzwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDDtb%2Bp6OwFYid98jzgIBEIA7hsF4wIkF%2BvLhiZzJDDR3OdjH4gqiHD4OUp1iYfWMhMLepdsgUzYi2GL01H8HsOzR2W%2FvWRT2m7IXhuEAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHCRIs6cGC2MwkI5G58BwMPAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMc1rwPTcIn6grNjgXAgEQgDsr151ItkO0NwnYhqLbjvzGnZkqTn2k2A6msEbEWbgFPupOADcunzi2YggVKHLzL67beP7TZainHM%2BE%2FwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAY0auwYZAuO2C7PblVaePGkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzbLVwOO1GnyEWZp%2BACARCAOx%2F68TKm55Sknx1s4Q9etJuKY%2FJtZaNsjbtTsh6NRhCVgUnc5fj1ZAQeMgl92YpY6tnD2LZ2uxIgTsJ5AgAAAAAMAAAQAAAAAAAAAAAAAAAAAI%2BPULAFpxg9aR1Ommhh75n%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLpUmHoV4Wf4iKRME44BEWNjMJYtxfqLXPpYOoWmfHBppwAIzRWUlU10HL33MDq7nGfrTYO5ld8VQeC5Nscg4e6UMc%3D&product=jira

The consent screen asks for:

- View Jira issue data · Create and manage issues · View user profiles
- **Manage Jira global settings**: to attach the Done gate (a workflow validator) to a project you choose
- App Storage
- **Share data with 2 domains outside of Atlassian**: `api.github.com` and GitHub's artifact storage, to read Foreman Verify runs and their recordings. Nothing else leaves Atlassian.

Privacy and terms: [PRIVACY.md](https://github.com/kd444/foreman-demo-app/blob/main/PRIVACY.md) · [TERMS.md](https://github.com/kd444/foreman-demo-app/blob/main/TERMS.md)

## 2. Load the demo

Jira settings (gear) → **Apps** → **Agent Foreman** → **Guided tour** → pick a project → **Load demo**.

This attaches the Done gate to that project and creates five demo work items with real CI proof. It works in team-managed and company-managed projects.

## 3. Follow the Guided tour

The tour walks each claim, with a way to check it outside Foreman. Full walkthrough: [JUDGES.md](../JUDGES.md).

The last stop uses agents over Atlassian MCP. A site admin first turns on **expose tools to MCP-compatible apps** for the site (it is off by default).

## Checked on a brand-new site

On a new free Jira site with no setup, a person used only what the screens said: install, Load demo on the default team-managed project, Done refused on the hollow item, the Proof Reel, the healed test refused, and a stale item re-proven with Re-run.

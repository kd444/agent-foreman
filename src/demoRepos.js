// The demo repos: the only GitHub repos this app knows by name. They back Load demo, the trial
// page, Try to fool Foreman and the stored-run fallback, and they are the only repos the app's own
// GitHub credential may serve (src/githubToken.js). Every other repo is whatever a team configures:
// its own test path and branch on Approve test, read with the site's own token (Agent Foreman
// settings, GitHub access) or anonymously when public.
export const DEMO_APP_REPO = 'kd444/foreman-demo-app';
export const DEMO_API_REPO = 'kd444/foreman-demo-api';
export const DEMO_TODOMVC_REPO = 'kd444/foreman-todomvc';
export const PRODUCT_REPO = 'kd444/agent-foreman';
export const DEMO_REPOS = [DEMO_APP_REPO, DEMO_API_REPO, DEMO_TODOMVC_REPO];

// Which Firebase project this deployment uses. The repo doesn't know: the app's own host says it, at run time.

/** None of it is secret: Firebase gives it to every browser. */
export interface ProjectConfig {
  apiKey: string;
  projectId: string;
  appId?: string;
}

const ADDRESS = '/__/firebase/init.json';

/** `null`: nobody has set up sign-in here. Rejects when that can't be found out now. */
export async function loadConfig(): Promise<ProjectConfig | null> {
  const response = await fetch(ADDRESS);
  if (response.status === 501) return null;
  if (!response.ok) throw new Error(`The sign-in settings answered ${response.status}.`);
  // A server without the Worker, such as the local one, gives the app's page for every address.
  const settings = (await response.json().catch(() => null)) as Partial<ProjectConfig> | null;
  const { apiKey, projectId, appId } = settings ?? {};
  if (!apiKey || !projectId) return null;
  return { apiKey, projectId, ...(appId && { appId }) };
}

import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-pkgdex-packages";
const VERSION = "0.1.0";
const SUBJECT_KIND = "pkgdex.package";
const DEFAULT_API_URL = "https://pkgdex.org/api";
const DEFAULT_QUERY = "nginx";
const VALID_SEARCH_SCOPES = new Set(["name", "summary", "files", "provides", "requires"]);

interface Config {
  apiUrl: string;
  query: string;
  scope?: string;
  distro?: string;
  repository?: string;
  arch?: string;
  license?: string;
  localQuery?: string;
  limit: number;
}

interface PkgdexRepository {
  id?: number;
  name?: string;
  distro?: string;
  version?: string;
  url?: string;
  official?: boolean;
  premium?: boolean;
}

interface PkgdexRelation {
  Name?: string;
  Flags?: string;
  Epoch?: string;
  Ver?: string;
  Rel?: string;
  Pre?: number;
}

interface PkgdexFile {
  Path?: string;
  Type?: string;
}

interface PkgdexChangelogEntry {
  Author?: string;
  DateUnix?: number;
  Text?: string;
}

interface PkgdexPackage {
  id?: number;
  name?: string;
  version?: string;
  release?: string;
  epoch?: string;
  summary?: string;
  description?: string;
  homepage?: string;
  license?: string;
  arch?: string;
  download_size?: number;
  installed_size?: number;
  location_href?: string;
  source_rpm?: string;
  repo_id?: number;
  repo_name?: string;
  distro?: string;
  repo_version?: string;
  repository?: PkgdexRepository;
  requires?: PkgdexRelation[] | null;
  provides?: PkgdexRelation[] | null;
  changelog?: PkgdexChangelogEntry[] | null;
  required_by?: PkgdexRelation[] | null;
  files?: PkgdexFile[] | null;
  [key: string]: unknown;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readScope(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const value = raw.toLowerCase();
  return VALID_SEARCH_SCOPES.has(value) ? value : undefined;
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("PKGDEX_API_URL"), DEFAULT_API_URL),
    query: optionalEnv("PKGDEX_QUERY") ?? DEFAULT_QUERY,
    scope: readScope(optionalEnv("PKGDEX_SCOPE")),
    distro: optionalEnv("PKGDEX_DISTRO"),
    repository: optionalEnv("PKGDEX_REPOSITORY"),
    arch: optionalEnv("PKGDEX_ARCH"),
    license: optionalEnv("PKGDEX_LICENSE"),
    localQuery: optionalEnv("PKGDEX_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("PKGDEX_LIMIT"), 50, 250),
  };
}

function encodePathSegment(value: string | number): string {
  return encodeURIComponent(String(value));
}

function normalized(value: string | number | undefined | null, maxLength = 80): string | undefined {
  const label = String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return label ? label.slice(0, maxLength).replace(/-+$/g, "") : undefined;
}

function cleanText(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .replace(/<[^>]*>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&ndash;|&mdash;/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || undefined;
}

function packageId(pkg: PkgdexPackage): number {
  if (typeof pkg.id !== "number" || !Number.isFinite(pkg.id)) throw new Error("pkgdex package is missing numeric id");
  return pkg.id;
}

function packageName(pkg: PkgdexPackage): string {
  const name = pkg.name?.trim();
  if (!name) throw new Error("pkgdex package is missing name");
  return name;
}

function packageSubjectId(pkgOrId: PkgdexPackage | number | string): string {
  const id = typeof pkgOrId === "object" ? packageId(pkgOrId) : Number.parseInt(String(pkgOrId), 10);
  if (!Number.isFinite(id) || id < 1) throw new Error("pkgdex package id is empty");
  return `${SUBJECT_KIND}:${encodePathSegment(id)}`;
}

function parsePackageSubjectId(id: string): number {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const parsed = Number.parseInt(decodeURIComponent(raw).trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) throw new Error(`expected id '${SUBJECT_KIND}:<package-id>', got '${id}'`);
  return parsed;
}

function repositoryName(pkg: PkgdexPackage): string | undefined {
  return pkg.repository?.name ?? pkg.repo_name;
}

function distroName(pkg: PkgdexPackage): string | undefined {
  return pkg.repository?.distro ?? pkg.distro;
}

function repoVersion(pkg: PkgdexPackage): string | undefined {
  return pkg.repository?.version ?? pkg.repo_version;
}

function relationNames(relations: PkgdexRelation[] | null | undefined): string[] {
  return (relations ?? []).map((relation) => relation.Name).filter((name): name is string => Boolean(name));
}

function latestChangelogIso(pkg: PkgdexPackage, fallback = new Date().toISOString()): string {
  const latest = (pkg.changelog ?? [])
    .map((entry) => entry.DateUnix)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .sort((a, b) => b - a)[0];
  return latest ? new Date(latest * 1000).toISOString() : fallback;
}

function nativeStatus(pkg: PkgdexPackage): string {
  if (pkg.repository?.premium) return "premium";
  if (pkg.repository?.official) return "official";
  return "listed";
}

function statusFromPackage(_pkg: PkgdexPackage): SubjectStatus {
  return "done";
}

function priorityFromPackage(pkg: PkgdexPackage): number {
  const status = nativeStatus(pkg);
  if (status === "official") return 2;
  if (status === "premium") return 3;
  return 4;
}

function packageUrl(config: Pick<Config, "apiUrl">, pkg: PkgdexPackage): string {
  return packageDetailsUrl(config, packageId(pkg)).toString();
}

function labelsFromPackage(config: Pick<Config, "query" | "scope" | "distro" | "repository" | "arch" | "license">, pkg: PkgdexPackage): string[] {
  const labels = new Set<string>(["pkgdex", "package", nativeStatus(pkg)]);
  labels.add(`id:${packageId(pkg)}`);
  labels.add(`name:${normalized(packageName(pkg)) ?? packageName(pkg)}`);
  if (pkg.version) labels.add(`version:${normalized(pkg.version) ?? pkg.version}`);
  if (pkg.arch) labels.add(`arch:${normalized(pkg.arch) ?? pkg.arch}`);
  if (pkg.license) labels.add(`license:${normalized(pkg.license) ?? pkg.license}`);
  const distro = distroName(pkg);
  if (distro) labels.add(`distro:${normalized(distro) ?? distro}`);
  const repo = repositoryName(pkg);
  if (repo) labels.add(`repo:${normalized(repo) ?? repo}`);
  const version = repoVersion(pkg);
  if (version) labels.add(`repo-version:${normalized(version) ?? version}`);
  if (config.query) labels.add(`query:${normalized(config.query) ?? "configured"}`);
  if (config.scope) labels.add(`scope:${normalized(config.scope) ?? "configured"}`);
  if (config.distro) labels.add(`configured-distro:${normalized(config.distro) ?? "configured"}`);
  if (config.repository) labels.add(`configured-repo:${normalized(config.repository) ?? "configured"}`);
  if (config.arch) labels.add(`configured-arch:${normalized(config.arch) ?? "configured"}`);
  if (config.license) labels.add(`configured-license:${normalized(config.license) ?? "configured"}`);
  for (const provide of relationNames(pkg.provides).slice(0, 8)) {
    const label = normalized(provide);
    if (label) labels.add(`provides:${label}`);
  }
  return [...labels];
}

function subjectFromPackage(config: Pick<Config, "apiUrl" | "query" | "scope" | "distro" | "repository" | "arch" | "license">, pkg: PkgdexPackage, fetchedAt = new Date().toISOString()): Subject {
  const updatedAt = latestChangelogIso(pkg, fetchedAt);
  return {
    id: packageSubjectId(pkg),
    kind: SUBJECT_KIND,
    title: packageName(pkg),
    description: cleanText(pkg.summary) ?? cleanText(pkg.description) ?? `pkgdex package metadata for ${packageName(pkg)}`,
    status: statusFromPackage(pkg),
    created_at: updatedAt,
    updated_at: updatedAt,
    labels: labelsFromPackage(config, pkg),
    assignee: distroName(pkg),
    url: packageUrl(config, pkg),
    native_status: nativeStatus(pkg),
    priority: priorityFromPackage(pkg),
    custom: {
      id: packageId(pkg),
      name: packageName(pkg),
      version: pkg.version,
      release: pkg.release,
      epoch: pkg.epoch,
      summary: cleanText(pkg.summary),
      description: cleanText(pkg.description),
      homepage: pkg.homepage,
      license: pkg.license,
      arch: pkg.arch,
      download_size: pkg.download_size,
      installed_size: pkg.installed_size,
      location_href: pkg.location_href,
      source_rpm: pkg.source_rpm,
      repo_id: pkg.repository?.id ?? pkg.repo_id,
      repo_name: repositoryName(pkg),
      distro: distroName(pkg),
      repo_version: repoVersion(pkg),
      repository: pkg.repository,
      requires: pkg.requires,
      provides: pkg.provides,
      required_by: pkg.required_by,
      files: pkg.files,
      changelog: pkg.changelog,
      latest_changelog_at: pkg.changelog ? updatedAt : undefined,
      raw: pkg,
    },
  };
}

function textMatches(value: string | undefined, needle: string): boolean {
  return (value ?? "").toLowerCase().includes(needle.toLowerCase());
}

function matchesConfiguredFilters(config: Config, pkg: PkgdexPackage): boolean {
  if (config.distro && !textMatches(distroName(pkg), config.distro)) return false;
  if (config.repository && !textMatches(repositoryName(pkg), config.repository)) return false;
  if (config.arch && !textMatches(pkg.arch, config.arch)) return false;
  if (config.license && !textMatches(pkg.license, config.license)) return false;
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    packageName(pkg),
    pkg.version,
    pkg.release,
    cleanText(pkg.summary),
    cleanText(pkg.description),
    pkg.homepage,
    pkg.license,
    pkg.arch,
    pkg.source_rpm,
    pkg.location_href,
    repositoryName(pkg),
    distroName(pkg),
    repoVersion(pkg),
    ...relationNames(pkg.requires),
    ...relationNames(pkg.provides),
    ...(pkg.files ?? []).map((file) => file.Path),
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, pkg: PkgdexPackage, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, pkg)) return false;
  const subject = subjectFromPackage(config, pkg);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (value === undefined || !Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

function searchPackagesUrl(config: Config): URL {
  const segments = config.scope ? ["search", config.scope, config.query] : ["search", config.query];
  return new URL(`${config.apiUrl}/${segments.map(encodePathSegment).join("/")}`);
}

function packageDetailsUrl(config: Pick<Config, "apiUrl">, id: number): URL {
  return new URL(`${config.apiUrl}/packages/${encodePathSegment(id)}`);
}

class PkgdexPackagesClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(url: URL): Promise<T> {
    const headers = new Headers();
    headers.set("Accept", "application/json");
    headers.set("User-Agent", `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`);
    const response = await fetch(url, { headers });
    const text = await response.text();
    if (!response.ok) throw new Error(`pkgdex API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<PkgdexPackage[]> {
    return this.requestJson<PkgdexPackage[]>(searchPackagesUrl(this.config));
  }

  async get(id: number): Promise<PkgdexPackage> {
    const pkg = await this.requestJson<PkgdexPackage>(packageDetailsUrl(this.config, id));
    if (!pkg.id) throw new Error(`pkgdex package not found: ${id}`);
    return pkg;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: PkgdexPackagesClient; config: Config } | null = null;
  const runtime = (): { client: PkgdexPackagesClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new PkgdexPackagesClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const packages = (await client.list()).filter((pkg) => matchesFilters(config, pkg, params)).slice(0, listLimit(params, config.limit));
      return {
        subjects: packages.map((pkg) => subjectFromPackage(config, pkg)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromPackage(config, await client.get(parsePackageSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["listed", "official", "premium"],
        status_dispatch_hints: [
          { native_status: "listed", status: "done" },
          { native_status: "official", status: "done" },
          { native_status: "premium", status: "done" },
        ],
        custom_fields: ["id", "name", "version", "release", "epoch", "summary", "description", "homepage", "license", "arch", "download_size", "installed_size", "location_href", "source_rpm", "repo_id", "repo_name", "distro", "repo_version", "repository", "requires", "provides", "required_by", "files", "changelog", "latest_changelog_at", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        const packages = await client.list();
        return packages.length > 0 ? { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null } : { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: "pkgdex package search returned no packages" };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  PkgdexPackagesClient,
  cleanText,
  distroName,
  labelsFromPackage,
  latestChangelogIso,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  packageDetailsUrl,
  packageId,
  packageName,
  packageSubjectId,
  packageUrl,
  parsePackageSubjectId,
  priorityFromPackage,
  relationNames,
  repoVersion,
  repositoryName,
  searchPackagesUrl,
  statusFromPackage,
  subjectFromPackage,
  type Config,
  type PkgdexPackage,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "pkgdex package search subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "PKGDEX_API_URL", description: `Optional pkgdex API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "PKGDEX_QUERY", description: "Optional package search query. Defaults to nginx.", required: false },
    { name: "PKGDEX_SCOPE", description: "Optional search scope: name, summary, files, provides, or requires.", required: false },
    { name: "PKGDEX_DISTRO", description: "Optional local distro filter such as Fedora, Debian, or openSUSE.", required: false },
    { name: "PKGDEX_REPOSITORY", description: "Optional local repository name filter.", required: false },
    { name: "PKGDEX_ARCH", description: "Optional local architecture filter such as x86_64 or noarch.", required: false },
    { name: "PKGDEX_LICENSE", description: "Optional local license filter such as MIT or GPL.", required: false },
    { name: "PKGDEX_LOCAL_QUERY", description: "Optional local text query applied after fetch.", required: false },
    { name: "PKGDEX_LIMIT", description: "Optional maximum package count from 1 to 250. Defaults to 50.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}

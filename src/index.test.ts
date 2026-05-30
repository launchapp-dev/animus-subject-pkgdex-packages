import { describe, expect, it } from "vitest";
import {
  cleanText,
  distroName,
  labelsFromPackage,
  latestChangelogIso,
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
} from "./index";

const config: Config = {
  apiUrl: "https://pkgdex.org/api",
  query: "nginx",
  limit: 50,
};

const pkg: PkgdexPackage = {
  id: 3267,
  name: "gerbera-nginx",
  version: "2.5.0-bp160.1.6",
  release: "bp160.1.6",
  epoch: "0",
  summary: "Nginx configuration for gerbera &amp; media server",
  description: "This subpackage contains the nginx configuration files",
  homepage: "https://gerbera.io",
  license: "GPL-2.0-only",
  arch: "x86_64",
  download_size: 34_911,
  installed_size: 789,
  location_href: "x86_64/gerbera-nginx-2.5.0-bp160.1.6.x86_64.rpm",
  source_rpm: "gerbera-2.5.0-bp160.1.6.src.rpm",
  repository: {
    id: 1,
    name: "OSS",
    distro: "openSUSE",
    version: "Leap 16.0",
    url: "https://download.opensuse.org/distribution/leap/16.0/repo/oss",
    official: true,
    premium: false,
  },
  requires: [
    { Name: "gerbera", Flags: "EQ", Epoch: "0", Ver: "2.5.0", Rel: "", Pre: 0 },
    { Name: "nginx", Flags: "", Epoch: "", Ver: "", Rel: "", Pre: 0 },
  ],
  provides: [
    { Name: "config(gerbera-nginx)", Flags: "EQ", Epoch: "0", Ver: "2.5.0", Rel: "bp160.1.6" },
    { Name: "gerbera-nginx", Flags: "EQ", Epoch: "0", Ver: "2.5.0", Rel: "bp160.1.6" },
  ],
  files: [{ Path: "/etc/nginx/vhosts.d/gerbera.conf", Type: "" }],
  changelog: [{ Author: "ecsos <ecsos@opensuse.org>", DateUnix: 1_735_300_800, Text: "Fix build error." }],
};

describe("pkgdex package helpers", () => {
  it("cleans text and builds ids", () => {
    expect(cleanText("<a>Nginx</a> &amp; packages")).toBe("Nginx & packages");
    expect(packageId(pkg)).toBe(3267);
    expect(packageName(pkg)).toBe("gerbera-nginx");
    expect(packageSubjectId(pkg)).toBe("pkgdex.package:3267");
    expect(parsePackageSubjectId("pkgdex.package:3267")).toBe(3267);
    expect(parsePackageSubjectId("3267")).toBe(3267);
    expect(() => parsePackageSubjectId("pkgdex.package:not-valid")).toThrow(/expected id/);
  });

  it("builds API URLs", () => {
    const searchUrl = searchPackagesUrl({ ...config, query: "web server", scope: "summary" });
    expect(searchUrl.toString()).toBe("https://pkgdex.org/api/search/summary/web%20server");
    const defaultUrl = searchPackagesUrl({ ...config, query: "nginx" });
    expect(defaultUrl.toString()).toBe("https://pkgdex.org/api/search/nginx");
    expect(packageDetailsUrl(config, 3267).toString()).toBe("https://pkgdex.org/api/packages/3267");
    expect(packageUrl(config, pkg)).toBe("https://pkgdex.org/api/packages/3267");
  });

  it("maps packages to subjects", () => {
    const subject = subjectFromPackage(config, pkg, "2026-05-30T22:30:00.000Z");
    expect(subject.id).toBe("pkgdex.package:3267");
    expect(subject.kind).toBe("pkgdex.package");
    expect(subject.title).toBe("gerbera-nginx");
    expect(subject.description).toBe("Nginx configuration for gerbera & media server");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("official");
    expect(subject.priority).toBe(2);
    expect(subject.assignee).toBe("openSUSE");
    expect(subject.url).toBe("https://pkgdex.org/api/packages/3267");
    expect(subject.updated_at).toBe("2024-12-27T12:00:00.000Z");
    expect(subject.custom?.repo_name).toBe("OSS");
    expect(subject.custom?.requires).toHaveLength(2);
    expect(subject.custom?.files).toHaveLength(1);
  });

  it("formats status, labels, and metadata", () => {
    expect(repositoryName(pkg)).toBe("OSS");
    expect(distroName(pkg)).toBe("openSUSE");
    expect(repoVersion(pkg)).toBe("Leap 16.0");
    expect(relationNames(pkg.requires)).toEqual(["gerbera", "nginx"]);
    expect(statusFromPackage(pkg)).toBe("done");
    expect(nativeStatus(pkg)).toBe("official");
    expect(nativeStatus({ ...pkg, repository: { ...pkg.repository, official: false, premium: true } })).toBe("premium");
    expect(nativeStatus({ ...pkg, repository: { ...pkg.repository, official: false, premium: false } })).toBe("listed");
    expect(priorityFromPackage({ ...pkg, repository: { ...pkg.repository, official: false, premium: true } })).toBe(3);
    expect(latestChangelogIso(pkg)).toBe("2024-12-27T12:00:00.000Z");
    expect(labelsFromPackage(config, pkg)).toEqual([
      "pkgdex",
      "package",
      "official",
      "id:3267",
      "name:gerbera-nginx",
      "version:2-5-0-bp160-1-6",
      "arch:x86-64",
      "license:gpl-2-0-only",
      "distro:opensuse",
      "repo:oss",
      "repo-version:leap-16-0",
      "query:nginx",
      "provides:config-gerbera-nginx",
      "provides:gerbera-nginx",
    ]);
  });

  it("filters packages", () => {
    expect(matchesConfiguredFilters({ ...config, distro: "suse" }, pkg)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, distro: "fedora" }, pkg)).toBe(false);
    expect(matchesConfiguredFilters({ ...config, repository: "oss" }, pkg)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, arch: "x86_64" }, pkg)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, license: "GPL" }, pkg)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "/etc/nginx" }, pkg)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "postgres" }, pkg)).toBe(false);
    expect(matchesFilters(config, pkg, { labels_all: ["pkgdex", "distro:opensuse"] })).toBe(true);
    expect(matchesFilters(config, pkg, { labels_any: ["license:mit"] })).toBe(false);
  });
});

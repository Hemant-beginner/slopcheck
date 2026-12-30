'use strict';
// 11.9.0: the ecosystem table, in one place, written from the code rather than
// from memory. Every entry names the registry that answers, the files the reader
// understands, the corpus project that proves the reader on a real project, and
// the fixture that proves a finding. A test fails if any of them is missing, and
// if the table drifts from data/ecosystems.json.
const ECOSYSTEMS = [
  {
    ecosystem: 'npm',
    display: 'npm',
    registry: 'registry.npmjs.org',
    endpoints: ['npm', 'npmDownloads'],
    manifests: ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'bun.lock'],
    corpus: 'next-app',
    fixture: 'local-and-prose',
    canFix: true,
    notes: 'the only ecosystem with a security-holding state and a download count'
  },
  {
    ecosystem: 'pypi',
    display: 'PyPI',
    registry: 'pypi.org',
    endpoints: ['pypi'],
    manifests: ['requirements.txt', 'pyproject.toml', 'Pipfile', 'setup.py', 'setup.cfg', 'poetry.lock', 'uv.lock'],
    corpus: 'django-app',
    fixture: 'fix-guard',
    canFix: true,
    notes: 'the import-name table lives here: cv2 is not a PyPI name'
  },
  {
    ecosystem: 'cargo',
    display: 'crates.io',
    registry: 'crates.io',
    endpoints: ['cargo'],
    manifests: ['Cargo.toml', 'Cargo.lock'],
    corpus: 'rust-cli',
    fixture: 'lockfiles',
    canFix: true,
    notes: 'a rename deletes the wrong line when the right crate is already declared'
  },
  {
    ecosystem: 'go',
    display: 'the Go module proxy',
    registry: 'proxy.golang.org',
    endpoints: ['go'],
    manifests: ['go.mod', 'go.sum'],
    corpus: 'go-service',
    fixture: 'go-replace',
    canFix: false,
    notes: 'a module path is a URL, and a replacement is what gets downloaded'
  },
  {
    ecosystem: 'rubygems',
    display: 'rubygems.org',
    registry: 'rubygems.org',
    endpoints: ['rubygems', 'rubygemsVersions'],
    manifests: ['Gemfile', 'Gemfile.lock', '*.gemspec'],
    corpus: 'rails',
    fixture: 'ruby',
    canFix: true,
    notes: "a range is repaired in Ruby's own shape (~> 7.2.1)"
  },
  {
    ecosystem: 'packagist',
    display: 'packagist',
    registry: 'repo.packagist.org',
    endpoints: ['packagist'],
    manifests: ['composer.json', 'composer.lock'],
    corpus: 'laravel',
    fixture: 'php',
    canFix: true,
    notes: 'composer replace is read as an override'
  },
  {
    ecosystem: 'maven',
    display: 'Maven Central',
    registry: 'repo1.maven.org',
    endpoints: ['maven'],
    manifests: ['pom.xml', 'build.gradle', 'build.gradle.kts', 'libs.versions.toml'],
    corpus: 'spring-petclinic',
    fixture: 'maven',
    canFix: true,
    notes: 'the coordinate is group:artifact, and both halves are judged'
  },
  {
    ecosystem: 'nuget',
    display: 'NuGet',
    registry: 'api.nuget.org',
    endpoints: ['nuget'],
    manifests: ['*.csproj', '*.fsproj', '*.vbproj', 'packages.config', 'packages.lock.json', 'Directory.Packages.props'],
    corpus: 'dotnet-api',
    fixture: 'nuget',
    canFix: true,
    notes: 'a pinned version is checked against the flat container'
  },
  {
    ecosystem: 'pub',
    display: 'pub.dev',
    registry: 'pub.dev',
    endpoints: ['pub'],
    manifests: ['pubspec.yaml', 'pubspec.lock'],
    corpus: 'flutter-app',
    fixture: 'pub-app',
    canFix: false,
    notes: 'pub.dev publishes likes rather than downloads'
  },
  {
    ecosystem: 'hex',
    display: 'hex.pm',
    registry: 'hex.pm',
    endpoints: ['hex'],
    manifests: ['mix.lock', 'mix.exs'],
    corpus: 'phoenix-app',
    fixture: 'hex-app',
    canFix: false,
    notes: 'the lock is Erlang term syntax, read as a documented subset'
  },
  {
    ecosystem: 'swift',
    display: 'github.com',
    registry: 'the repository itself',
    endpoints: ['swift'],
    manifests: ['Package.resolved'],
    corpus: 'swift-cli',
    fixture: 'swift-app',
    canFix: false,
    notes: 'no registry: the repository is asked for its tags, and a 403 is unchecked'
  },
  {
    ecosystem: 'cocoapods',
    display: 'CocoaPods trunk',
    registry: 'trunk.cocoapods.org',
    endpoints: ['cocoapods'],
    manifests: ['Podfile.lock'],
    corpus: 'ios-app',
    fixture: 'pod-app',
    canFix: false,
    notes: 'one pod per request; the tool cache is the local cache'
  },
  {
    ecosystem: 'hackage',
    display: 'Hackage',
    registry: 'a local index',
    endpoints: ['hackage'],
    manifests: ['stack.yaml.lock', '*.cabal'],
    corpus: 'haskell-cli',
    fixture: 'haskell-app',
    canFix: false,
    notes: 'no index is exit 2 naming the file it wanted'
  },
  {
    ecosystem: 'julia',
    display: 'the General registry',
    registry: 'a local registry file',
    endpoints: ['julia'],
    manifests: ['Manifest.toml'],
    corpus: 'julia-pkg',
    fixture: 'julia-app',
    canFix: false,
    notes: 'a name miss and a UUID mismatch are two different findings'
  },
  {
    ecosystem: 'conda',
    display: 'conda-forge',
    registry: 'api.anaconda.org',
    endpoints: ['conda'],
    manifests: ['environment.yml', 'environment.yaml'],
    corpus: 'conda-env',
    fixture: 'conda-app',
    canFix: false,
    notes: 'conda names are never compared with PyPI names'
  },
  {
    ecosystem: 'cran',
    display: 'CRAN',
    registry: 'cran.r-project.org',
    endpoints: ['cran'],
    manifests: ['renv.lock'],
    corpus: 'r-analysis',
    fixture: 'renv-app',
    canFix: false,
    notes: 'archived is its own answer, not a miss'
  }
];

module.exports = { ECOSYSTEMS };

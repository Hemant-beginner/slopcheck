# Ecosystems

What this tool reads, and what it can and cannot verify in each place. The table
is generated from `src/ecosystems.js` by `scripts/ecosystems.js`, and
`test/ecosystems.js` fails if it drifts.

<!-- ecosystems:start -->
| Ecosystem | Registry | Files read | `--fix` | Corpus project |
| --- | --- | --- | --- | --- |
| npm (`npm`) | registry.npmjs.org | package.json, package-lock.json, npm-shrinkwrap.json, yarn.lock, pnpm-lock.yaml, pnpm-workspace.yaml, bun.lock | yes | `fixtures/corpus/next-app` |
| PyPI (`pypi`) | pypi.org | requirements.txt, pyproject.toml, Pipfile, setup.py, setup.cfg, poetry.lock, uv.lock | yes | `fixtures/corpus/django-app` |
| crates.io (`cargo`) | crates.io | Cargo.toml, Cargo.lock | yes | `fixtures/corpus/rust-cli` |
| the Go module proxy (`go`) | proxy.golang.org | go.mod, go.sum | no | `fixtures/corpus/go-service` |
| rubygems.org (`rubygems`) | rubygems.org | Gemfile, Gemfile.lock, *.gemspec | yes | `fixtures/corpus/rails` |
| packagist (`packagist`) | repo.packagist.org | composer.json, composer.lock | yes | `fixtures/corpus/laravel` |
| Maven Central (`maven`) | repo1.maven.org | pom.xml, build.gradle, build.gradle.kts, libs.versions.toml | yes | `fixtures/corpus/spring-petclinic` |
| NuGet (`nuget`) | api.nuget.org | *.csproj, *.fsproj, *.vbproj, packages.config, packages.lock.json, Directory.Packages.props | yes | `fixtures/corpus/dotnet-api` |
| pub.dev (`pub`) | pub.dev | pubspec.yaml, pubspec.lock | no | `fixtures/corpus/flutter-app` |
| hex.pm (`hex`) | hex.pm | mix.lock, mix.exs | no | `fixtures/corpus/phoenix-app` |
| github.com (`swift`) | the repository itself | Package.resolved | no | `fixtures/corpus/swift-cli` |
| CocoaPods trunk (`cocoapods`) | trunk.cocoapods.org | Podfile.lock | no | `fixtures/corpus/ios-app` |
| Hackage (`hackage`) | a local index | stack.yaml.lock, *.cabal | no | `fixtures/corpus/haskell-cli` |
| the General registry (`julia`) | a local registry file | Manifest.toml | no | `fixtures/corpus/julia-pkg` |
| conda-forge (`conda`) | api.anaconda.org | environment.yml, environment.yaml | no | `fixtures/corpus/conda-env` |
| CRAN (`cran`) | cran.r-project.org | renv.lock | no | `fixtures/corpus/r-analysis` |
<!-- ecosystems:end -->

A row that says `--fix` no is not a gap in the tool's honesty: the repair path
exists for the ecosystems where a name can be rewritten without guessing at a
version range, and the other rows are named rather than implied.

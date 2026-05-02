#!/usr/bin/env sh
set -eu

repository="${OH_MY_CLI_REPOSITORY:-flyingsquirrel0419/oh-my-cli}"
version="${OH_MY_CLI_VERSION:-0.1.0}"
repo_url="${OH_MY_CLI_REPO_URL:-https://github.com/$repository/releases/download/v$version/oh-my-cli-$version.tar.gz}"
repo_git="${OH_MY_CLI_REPO:-}"
expected_sha256="${OH_MY_CLI_SHA256:-}"
prefix="${OH_MY_CLI_PREFIX:-$HOME/.local}"
install_dir="$prefix/share/oh-my-cli"
bin_dir="$prefix/bin"
tmp_dir="$(mktemp -d)"

cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

sha256_file() {
  file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print $1}'
  else
    shasum -a 256 "$file" | awk '{print $1}'
  fi
}

mkdir -p "$install_dir" "$bin_dir"

if command -v git >/dev/null 2>&1 && [ "${OH_MY_CLI_GIT:-}" = "1" ]; then
  if [ -z "$repo_git" ]; then
    echo "Set OH_MY_CLI_REPO to a git URL when using OH_MY_CLI_GIT=1." >&2
    exit 1
  fi
  git clone --depth 1 "$repo_git" "$tmp_dir/src"
else
  if ! command -v curl >/dev/null 2>&1; then
    echo "curl is required" >&2
    exit 1
  fi
  archive="$tmp_dir/oh-my-cli.tar.gz"
  curl -fsSL "$repo_url" -o "$archive"
  if [ -z "$expected_sha256" ]; then
    expected_sha256="$(curl -fsSL "$repo_url.sha256" 2>/dev/null | awk '{print $1}' || true)"
  fi
  if [ -n "$expected_sha256" ]; then
    actual_sha256="$(sha256_file "$archive")"
    if [ "$actual_sha256" != "$expected_sha256" ]; then
      echo "Checksum mismatch for $repo_url" >&2
      echo "Expected: $expected_sha256" >&2
      echo "Actual:   $actual_sha256" >&2
      exit 1
    fi
  fi
  tar -xzf "$archive" -C "$tmp_dir"
  src_dir="$(find "$tmp_dir" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  cp -R "$src_dir"/. "$install_dir"
fi

if [ -d "$tmp_dir/src" ]; then
  cp -R "$tmp_dir/src"/. "$install_dir"
fi

chmod +x "$install_dir/bin/oh-my-cli.js"
cat > "$bin_dir/oh-my-cli" <<EOF
#!/usr/bin/env sh
exec node "$install_dir/bin/oh-my-cli.js" "\$@"
EOF
chmod +x "$bin_dir/oh-my-cli"

echo "Installed oh-my-cli to $install_dir"
echo "Make sure $bin_dir is on PATH, then run: oh-my-cli"

#!/usr/bin/env sh
set -eu

out_dir="dist"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --out)
      out_dir="$2"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

version="$(node -p "JSON.parse(require('fs').readFileSync('package.json', 'utf8')).version")"
name="oh-my-cli-$version"
tmp_dir="$(mktemp -d)"

cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

stage="$tmp_dir/$name"
mkdir -p "$stage" "$out_dir"

cp package.json README.md install.sh "$stage/"
cp -R bin docs scripts src "$stage/"
chmod +x "$stage/bin/oh-my-cli.js" "$stage/install.sh"

archive="$out_dir/$name.tar.gz"
tar -czf "$archive" -C "$tmp_dir" "$name"
if command -v sha256sum >/dev/null 2>&1; then
  (cd "$out_dir" && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256")
else
  shasum -a 256 "$archive" | sed "s#  $archive#  $name.tar.gz#" > "$archive.sha256"
fi
echo "$archive"

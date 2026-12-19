#!/usr/bin/env bash
set -euo pipefail

# Microsoft.ML.OnnxRuntime 1.30.0 is the official package that contains the
# iOS XCFramework. Its SHA-512 is pinned from the NuGet v3 catalog metadata.
readonly package_version='1.30.0'
readonly package_sha512='c53828f8fd96588d41aca41bf75f86f18475b3f4851f4ef166e738da47604b623a18b18e00a9cc56116a0a4ee799c7ba2fa6a3868f3001caa2c58022c1f13bf6'
readonly package_url="https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/${package_version}/microsoft.ml.onnxruntime.${package_version}.nupkg"

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
vendor_dir="$repo_root/vendor/onnxruntime-c"
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

package_path="$work_dir/microsoft.ml.onnxruntime.${package_version}.nupkg"
framework_zip="$work_dir/onnxruntime.xcframework.zip"
extract_dir="$work_dir/extracted"

echo "Downloading Microsoft's ONNX Runtime ${package_version} NuGet package..."
curl --fail --location --retry 3 --retry-all-errors --connect-timeout 30 \
  "$package_url" --output "$package_path"

actual_sha512="$(shasum -a 512 "$package_path" | awk '{ print tolower($1) }')"
if [[ "$actual_sha512" != "$package_sha512" ]]; then
  echo "::error::The NuGet package SHA-512 did not match the pinned official digest."
  exit 1
fi

unzip -p "$package_path" runtimes/ios/native/onnxruntime.xcframework.zip > "$framework_zip"
unzip -p "$package_path" LICENSE > "$work_dir/LICENSE"
mkdir -p "$extract_dir"
unzip -q "$framework_zip" -d "$extract_dir"

framework_dir="$extract_dir/onnxruntime.xcframework"
headers_dir="$framework_dir/ios-arm64/onnxruntime.framework/Headers"
if [[ ! -s "$framework_dir/Info.plist" || ! -s "$headers_dir/onnxruntime_c_api.h" || ! -s "$headers_dir/onnxruntime_cxx_api.h" ]]; then
  echo "::error::The NuGet package did not contain the expected iOS XCFramework and headers."
  exit 1
fi

rm -rf "$vendor_dir/onnxruntime.xcframework" "$vendor_dir/Headers" "$vendor_dir/LICENSE"
cp -R "$framework_dir" "$vendor_dir/onnxruntime.xcframework"
mkdir -p "$vendor_dir/Headers"
cp "$headers_dir"/*.h "$vendor_dir/Headers/"
cp "$work_dir/LICENSE" "$vendor_dir/LICENSE"

echo "Verified SHA-512 and prepared the local onnxruntime-c ${package_version} pod."

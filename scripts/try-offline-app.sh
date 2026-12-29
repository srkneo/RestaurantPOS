#!/usr/bin/env bash
# OFFA2b: starts a simulated Android phone, installs AllInOne POS Offline and lets try-offline-app.mjs sell a tea in it.
# GitHub's machines have the Android tools and hardware help (KVM); without KVM a simulated phone is far too slow.
set -euo pipefail
apk="$1"
sdk="${ANDROID_HOME:?The Android tools are missing}"
tools="$sdk/cmdline-tools/latest/bin"
image="system-images;android-34;default;x86_64"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules > /dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm
"$tools/sdkmanager" emulator platform-tools "$image" > /dev/null
echo no | "$tools/avdmanager" create avd -n shop -k "$image" -d pixel_4a --force > /dev/null
export PATH="$sdk/platform-tools:$PATH"
"$sdk/emulator/emulator" -avd shop -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > emulator.log 2>&1 &
phone=$!
trap 'kill "$phone" 2> /dev/null || true' EXIT
timeout 300 adb wait-for-device
timeout 300 bash -c 'until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 2; done'
adb install -r "$apk"
timeout 300 node scripts/try-offline-app.mjs

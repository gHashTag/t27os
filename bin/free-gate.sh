#!/bin/zsh
# Free-space gate: run before heavy tasks (Xcode builds, model downloads,
# FPGA toolchain installs). Exits 1 when free space on Data is below the
# threshold (default 20 GiB, override with $1 in GiB).
threshold=${1:-20}
avail_kb=$(df -k /System/Volumes/Data | tail -n1 | awk '{print $4}')
avail_gib=$(( avail_kb / 1024 / 1024 ))
echo "Data free: ${avail_gib} GiB (threshold: ${threshold} GiB)"
if (( avail_gib < threshold )); then
  echo "FREE-GATE: below threshold - do not start heavy tasks" >&2
  exit 1
fi
echo "FREE-GATE: ok"

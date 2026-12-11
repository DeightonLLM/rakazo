#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf '%s\n' \
    'Usage: sudo scripts/install-rakazo-availability-probe.sh' \
    'Installs a read-only systemd timer; it does not change Rakazo, Nginx, DNS, or certificates.' \
    'Rollback: disable the timer, remove the three installed files, then systemctl daemon-reload.'
}

if [[ ${1:-} == --help ]]; then
  usage
  exit 0
fi

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
repo_root=$(cd "$script_dir/.." && pwd -P)
install_root=${RAKAZO_INSTALL_ROOT:-/}
if [[ $install_root != / && ${RAKAZO_INSTALL_TEST:-0} != 1 ]]; then
  printf '%s\n' 'rakazo probe install: non-root install root is test-only' >&2
  exit 64
fi
if [[ $install_root == / && $(id -u) -ne 0 ]]; then
  printf '%s\n' 'rakazo probe install: run through sudo after the Captain gate is approved' >&2
  exit 64
fi

probe_source="$repo_root/scripts/rakazo-availability-probe.sh"
service_source="$repo_root/infra/monitoring/rakazo-availability-probe.service"
timer_source="$repo_root/infra/monitoring/rakazo-availability-probe.timer"
probe_target="$install_root/usr/local/libexec/rakazo-availability-probe"
service_target="$install_root/etc/systemd/system/rakazo-availability-probe.service"
timer_target="$install_root/etc/systemd/system/rakazo-availability-probe.timer"

for source in "$probe_source" "$service_source" "$timer_source"; do
  if [[ ! -f $source ]]; then
    printf 'rakazo probe install: missing source artifact %s\n' "${source##*/}" >&2
    exit 66
  fi
done
for target in "$probe_target" "$service_target" "$timer_target"; do
  if [[ -e $target ]]; then
    printf 'rakazo probe install: refusing to overwrite existing %s\n' "${target##*/}" >&2
    exit 64
  fi
done

install -D -m 0755 "$probe_source" "$probe_target"
install -D -m 0644 "$service_source" "$service_target"
install -D -m 0644 "$timer_source" "$timer_target"

if [[ $install_root == / ]]; then
  systemctl daemon-reload
  systemctl enable --now rakazo-availability-probe.timer
  printf '%s\n' 'installed and enabled rakazo-availability-probe.timer'
else
  printf 'staged probe and timer units under %s\n' "$install_root"
fi

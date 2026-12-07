#!/bin/sh
set -eu

# Run inside the same host/container as the JS action, so localhost always
# resolves to this job. Nibbler's --to-images requires a trusted HTTPS endpoint.
work="$RUNNER_TEMP/test-registry"
mkdir -p "$work"
cd "$work"
case "$(uname -m)" in
  x86_64) arch=amd64; hash=f5aab6783c3cadcb8b9631a21455d7fd5c51cc19beccdac810231c39cc6c12be ;;
  aarch64) arch=arm64; hash=4dedb612b0efc4f73aad69fe767fd9c912a91e7f40c0dd92e71ecc2c11963f32 ;;
  *) exit 1 ;;
esac
curl -fsSL --retry 3 "https://github.com/distribution/distribution/releases/download/v3.1.3/registry_3.1.3_linux_$arch.tar.gz" -o registry.tar.gz
echo "$hash  registry.tar.gz" | sha256sum -c -
tar xzf registry.tar.gz registry

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout registry.key -out registry.crt
cat /etc/ssl/certs/ca-certificates.crt registry.crt > trust.pem
echo "SSL_CERT_FILE=$work/trust.pem" >> "$GITHUB_ENV"
cat > registry.yml <<EOF
version: 0.1
storage:
  filesystem:
    rootdirectory: $work/data
http:
  addr: 127.0.0.1:5000
  tls:
    certificate: $work/registry.crt
    key: $work/registry.key
EOF
./registry serve registry.yml > registry.log 2>&1 &
curl --cacert registry.crt -fsS --retry 10 --retry-connrefused \
  https://localhost:5000/v2/ || { cat registry.log; exit 1; }

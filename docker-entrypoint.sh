#!/bin/sh
# Entrypoint del contenedor del frontend.
#
# Resuelve ÚNICAMENTE la variable ${BACKEND_URL} en la plantilla de Nginx (sin tocar
# las variables internas de Nginx como $host o $remote_addr) y arranca el servidor.
set -eu

: "${BACKEND_URL:=http://host.docker.internal:8080}"

# Dominio al que redirige la URL run.app. Se limpia a caracteres de hostname: va dentro de la config de Nginx.
DOMINIO_PUBLICO=$(printf '%s' "${DOMINIO_PUBLICO:-portal-brokers.proyectivaseguros.com}" | tr -cd 'a-zA-Z0-9.-')
export DOMINIO_PUBLICO

echo "[front] Configurando reverse-proxy /api -> ${BACKEND_URL}"
echo "[front] La URL run.app redirige a https://${DOMINIO_PUBLICO}"

# Sustituye solo BACKEND_URL y DOMINIO_PUBLICO; el resto de $variables quedan intactas para Nginx.
envsubst '${BACKEND_URL} ${DOMINIO_PUBLICO}' \
  < /etc/nginx/templates/default.conf.template \
  > /etc/nginx/conf.d/default.conf

# Módulos del broker en mejora (solo producción los define). Se limpia a letras y espacios: va dentro de un script.
MODULOS=$(printf '%s' "${MODULOS_EN_MANTENIMIENTO:-}" | tr -cd 'a-z ')
printf 'window.MODULOS_EN_MANTENIMIENTO = "%s";\n' "$MODULOS" > /usr/share/nginx/html/config.js
echo "[front] Módulos en mantenimiento: ${MODULOS:-ninguno}"

# Arranca Nginx en primer plano (PID 1).
exec nginx -g 'daemon off;'

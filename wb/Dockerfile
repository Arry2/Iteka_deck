# Itekadeck website: a tiny nginx image that serves the static files.
FROM nginx:1.27-alpine

# Our server settings replace nginx's default site.
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf

# Only the files the website needs (see .dockerignore).
COPY index.html robots.txt sitemap.xml /usr/share/nginx/html/
COPY img   /usr/share/nginx/html/img
COPY video /usr/share/nginx/html/video
COPY intro /usr/share/nginx/html/intro

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

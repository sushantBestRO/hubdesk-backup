"""Builds public/index.html from app.css + shell.html + app.js (one page, no external files except the icons)."""
import os
d = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(d)
css = open(os.path.join(d, 'app.css')).read(); js = open(os.path.join(d, 'app.js')).read(); body = open(os.path.join(d, 'shell.html')).read()
LOGO = 'https://lh3.googleusercontent.com/d/1JKLdADiG5sUwKCopNXLWjb4l_Kt7eMP3'
page = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
  '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">\n'
  '<meta name="theme-color" content="#C8102E">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-capable" content="yes">\n'
  '<meta name="apple-mobile-web-app-title" content="BRL Hub">\n<meta name="robots" content="noindex, nofollow">\n<title>BRL Hub Desk</title>\n'
  '<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="icon-192.png">\n'
  '<script>\n/* Driver links (?d=…) open the driver page. */\nif (/[?&]d=/.test(location.search)) location.replace("driver.html" + location.search);\nvar EXEC = "api";\n</script>\n'
  '<style>\n' + css + '</style>\n</head>\n<body>\n' + body + '\n<script>\n'
  'var BOOT = { pin: true, logo: "' + LOGO + '", hubs: [], doers: [], holdReasons: [], close: [], halt: [] };\n' + js + '</script>\n</body>\n</html>\n')
open(os.path.join(root, "public", "index.html"), 'w').write(page)
print('built public/index.html', len(page))

python3
-c
with open('c:\\Users\\Cesar Dla Croix\\Desktop\\ronda-app\\landing.html', 'r', encoding='utf-8') as f: c=f.read(); c=c.replace('<li><a href=\
/app#legal-privacidad\>Política de Tratamiento de Datos \(Ley 1581\)</a></li>', '<li><a href=\/app#politica-cookies\>Política de Cookies y Tecnologías de Rastreo</a></li>\\n            <li><a href=\/app#legal-privacidad\>Política de Tratamiento de Datos \(Ley 1581\)</a></li>'); with open('c:\\Users\\Cesar Dla Croix\\Desktop\\ronda-app\\landing.html', 'w', encoding='utf-8') as f: f.write(c)

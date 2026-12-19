import re

with open(r'c:\Users\Cesar Dla Croix\Desktop\ronda-app\ronda-mail-studio\src\data\defaultTemplates.js', 'r', encoding='utf8') as f:
    content = f.read()

# Add banner placeholder before "Si surge algún imprevisto" in the waitlist template
old = '<p style="margin:0;font-size:13px;line-height:1.5;color:#737373;text-align:center;">\n                Si surge algún imprevisto, responde a este correo con al menos 24h de anticipación.'

new = '{{#if bannerUrl}}<p style="margin:0;font-size:13px;line-height:1.5;color:#737373;text-align:center;"><img src="{{bannerUrl}}" alt="Banner RONDA" style="max-width:600px; width:100%; display:block; margin:0 auto; border-radius:12px;" /></p>{{/if}}\n                Si surge algún imprevisto, responde a este correo con al menos 24h de anticipación.'

if old in content:
    content = content.replace(old, new, 1)
    with open(r'c:\Users\Cesar Dla Croix\Desktop\ronda-app\ronda-mail-studio\src\data\defaultTemplates.js', 'w', encoding='utf8') as f:
        f.write(content)
    print('Successfully added bannerUrl placeholder')
else:
    print('Pattern not found, trying alternative...')
    # Try with different encoding
    pass
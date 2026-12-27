#!/usr/bin/env python3
import re

with open('firestore.rules', 'r', encoding='utf-8') as f:
    content = f.read()

# The issue: \\n in Firestore rules is literal backslash-n, not a newline
# Fix: remove the \\n escape sequences that break the rules compiler
# We need to replace the problematic pattern in isMasterAdmin function

# Pattern: \\(\\n\s*['\"]role['\"]\s*in\s*request\.auth\.token\s*&&\s*
# Replace with just the relevant part without the \\n

# Fix the specific isMasterAdmin return statement
old_pattern = r"return isSignedIn\(\\) \&\& \(\\\\n\s*['\"]role['\"]\s*in\s*request\.auth\.token\s*\&\&\\n\s*request\.auth\.token\.role\s*==\s*['\"]superadmin['\"]\\n\s*\)"
new_text = "return isSignedIn() && 'role' in request.auth.token && request.auth.token.role == 'superadmin'"

content = re.sub(old_pattern, new_text, content)

# Also fix any other \\n that might appear
content = content.replace('\\\\n', '')

with open('firestore.rules', 'w', encoding='utf-8') as f:
    f.write(content)

print("Fixed firestore.rules")
#!/bin/bash
# Script to add SEO improvements to all HTML files

cd /home/user/GZVBmalawi-fix

# Define page-specific data
declare -A PAGE_TITLES=(
  ["index.html"]="Home — Train. Play. Rise."
  ["training.html"]="Training Tips & Drills"
  ["live.html"]="Live Streams & Highlights"
  ["videos.html"]="Community Videos"
  ["teams.html"]="Teams & Rosters"
  ["leaderboard.html"]="Player Rankings & Stats"
  ["matches.html"]="Match Schedule & Booking"
  ["register.html"]="Player & Team Registration"
  ["donate.html"]="Support the Community"
  ["login.html"]="Sign In"
  ["locker.html"]="Coach Locker Room"
  ["walkthrough.html"]="Website Guide"
)

declare -A PAGE_DESCRIPTIONS=(
  ["index.html"]="Gen Z Volleyball Malawi — the home of under-25 volleyball in Malawi. Training, live streams, registration, leaderboard, and more."
  ["training.html"]="Improve your volleyball skills with expert training tips, drills, and video guides for serving, spiking, passing, and more."
  ["live.html"]="Watch live volleyball streams, highlights replays, and go live with your own camera. Share watch links with friends."
  ["videos.html"]="Upload and watch volleyball highlights, training clips, and match replays from the Gen Z Volleyball Malawi community."
  ["teams.html"]="Browse all registered volleyball teams in Malawi. View rosters, logos, cities, and contact information."
  ["leaderboard.html"]="See the top volleyball players ranked by skill points, MVPs, and performance stats."
  ["matches.html"]="Schedule matches, book practice sessions, and view upcoming fixtures and results."
  ["register.html"]="Register as a volleyball player or team. Upload photos, sign waivers, and join the community."
  ["donate.html"]="Support Gen Z Volleyball Malawi with donations for gear, transport, court rentals, and tournament fees."
  ["login.html"]="Sign in to your Gen Z Volleyball Malawi account. Access coach locker room and team features."
  ["locker.html"]="Password-protected area for coaches to share strategy videos, private feedback, and team rosters."
  ["walkthrough.html"]="Complete guide to using the Gen Z Volleyball Malawi website with audio narration."
)

declare -A PAGE_KEYWORDS=(
  ["index.html"]="volleyball, malawi, under-25, youth sports, live streaming, training"
  ["training.html"]="volleyball training, drills, skills, serve, spike, pass, set, block"
  ["live.html"]="live stream, volleyball highlights, watch live, go live, camera stream"
  ["videos.html"]="volleyball videos, highlights, training clips, match replays, upload"
  ["teams.html"]="volleyball teams, roster, team directory, malawi sports"
  ["leaderboard.html"]="volleyball rankings, player stats, MVP, leaderboard"
  ["matches.html"]="volleyball matches, schedule, booking, fixtures, results"
  ["register.html"]="volleyball registration, player signup, team signup, join"
  ["donate.html"]="donate, support, fundraising, volleyball sponsorship"
  ["login.html"]="login, sign in, account, coach access"
  ["locker.html"]="coach resources, strategy, feedback, locker room"
  ["walkthrough.html"]="website guide, tutorial, how to use"
)

# Process each HTML file
for file in "${!PAGE_TITLES[@]}"; do
  if [ -f "$file" ]; then
    echo "Processing $file..."
    
    TITLE="${PAGE_TITLES[$file]}"
    DESC="${PAGE_DESCRIPTIONS[$file]}"
    KEYWORDS="${PAGE_KEYWORDS[$file]}"
    CANONICAL="https://michaelkanjodo-hub.github.io/GZVBmalawi/$file"
    
    # Update title tag
    sed -i "s|<title>.*</title>|<title>$TITLE — Gen Z Volleyball Malawi</title>|" "$file"
    
    # Add canonical tag if not exists
    if ! grep -q 'rel="canonical"' "$file"; then
      sed -i "s|</head>|<link rel=\"canonical\" href=\"$CANONICAL\">\n</head>|" "$file"
    fi
    
    # Add meta description if not exists
    if ! grep -q 'meta name="description"' "$file"; then
      sed -i "s|</head>|<meta name=\"description\" content=\"$DESC\">\n</head>|" "$file"
    fi
    
    # Add meta keywords if not exists
    if ! grep -q 'meta name="keywords"' "$file"; then
      sed -i "s|</head>|<meta name=\"keywords\" content=\"$KEYWORDS\">\n</head>|" "$file"
    fi
    
    # Add Open Graph tags if not exists
    if ! grep -q 'og:title' "$file"; then
      sed -i "s|</head>|<meta property=\"og:title\" content=\"$TITLE — Gen Z Volleyball Malawi\">\n<meta property=\"og:description\" content=\"$DESC\">\n<meta property=\"og:image\" content=\"https://michaelkanjodo-hub.github.io/GZVBmalawi/og-image.html\">\n<meta property=\"og:url\" content=\"$CANONICAL\">\n<meta property=\"og:type\" content=\"website\">\n<meta property=\"og:site_name\" content=\"Gen Z Volleyball Malawi\">\n</head>|" "$file"
    fi
    
    # Add Twitter Card tags if not exists
    if ! grep -q 'twitter:card' "$file"; then
      sed -i "s|</head>|<meta name=\"twitter:card\" content=\"summary_large_image\">\n<meta name=\"twitter:title\" content=\"$TITLE — Gen Z Volleyball Malawi\">\n<meta name=\"twitter:description\" content=\"$DESC\">\n<meta name=\"twitter:image\" content=\"https://michaelkanjodo-hub.github.io/GZVBmalawi/og-image.html\">\n</head>|" "$file"
    fi
    
    # Add favicon if not exists
    if ! grep -q 'rel="icon"' "$file"; then
      sed -i "s|</head>|<link rel=\"icon\" type=\"image/svg+xml\" href=\"favicon.svg\">\n<link rel=\"icon\" type=\"image/png\" sizes=\"32x32\" href=\"favicon.svg\">\n<link rel=\"apple-touch-icon\" sizes=\"180x180\" href=\"favicon.svg\">\n</head>|" "$file"
    fi
    
    # Add breadcrumb structured data
    if ! grep -q '"BreadcrumbList"' "$file"; then
      BREADCRUMB='<script type="application\/ld+json">{"@context":"https:\/\/schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":"https:\/\/michaelkanjodo-hub.github.io\/GZVBmalawi\/"},{"@type":"ListItem","position":2,"name":"'"$TITLE"'","item":"'"$CANONICAL"'"}]}<\/script>'
      sed -i "s|</head>|$BREADCRUMB\n</head>|" "$file"
    fi
    
    echo "  ✓ Updated $file"
  fi
done

echo "Done processing all files!"

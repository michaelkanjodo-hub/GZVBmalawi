/* =========================================================
   SEO & Performance Enhancements
   ========================================================= */

const SEO = {
  init() {
    this.disableRightClick();
    this.addBreadcrumbs();
    this.addLocalBusinessSchema();
    this.addInternalLinks();
    this.fixImageAltText();
    this.removePlaceholderTexts();
    this.addSkipNavigation();
    this.fixConsoleErrors();
  },

  // Disable right-click context menu
  disableRightClick() {
    document.addEventListener('contextmenu', (e) => {
      // Only disable on non-input elements
      if (!e.target.closest('input, textarea, select, [contenteditable]')) {
        e.preventDefault();
        // Show custom message
        const msg = document.createElement('div');
        msg.style.cssText = `
          position: fixed;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          background: var(--c-card, #12203b);
          color: var(--c-text, #f5f7fb);
          padding: 20px 30px;
          border-radius: 12px;
          box-shadow: 0 20px 40px rgba(0,0,0,0.5);
          z-index: 10000;
          font-size: 16px;
          text-align: center;
          border: 1px solid rgba(255,255,255,0.1);
        `;
        msg.innerHTML = '🏐 Content protected by <strong>Gen Z Volleyball Malawi</strong>';
        document.body.appendChild(msg);
        setTimeout(() => msg.remove(), 2000);
      }
    });
  },

  // Add breadcrumb navigation
  addBreadcrumbs() {
    const main = document.querySelector('main');
    if (!main) return;

    const pageName = document.title.split('—')[0].trim() || 'Home';
    const breadcrumbs = document.createElement('nav');
    breadcrumbs.setAttribute('aria-label', 'Breadcrumb');
    breadcrumbs.className = 'breadcrumb-nav';
    breadcrumbs.innerHTML = `
      <div class="container">
        <ol class="breadcrumb" itemscope itemtype="https://schema.org/BreadcrumbList">
          <li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem">
            <a itemprop="item" href="index.html">
              <span itemprop="name">🏠 Home</span>
            </a>
            <meta itemprop="position" content="1" />
          </li>
          ${pageName !== 'Home' ? `
          <li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem">
            <span itemprop="name">${pageName}</span>
            <meta itemprop="position" content="2" />
          </li>` : ''}
        </ol>
      </div>
    `;
    main.insertBefore(breadcrumbs, main.firstChild);

    // Add breadcrumb styles
    if (!document.getElementById('breadcrumb-styles')) {
      const style = document.createElement('style');
      style.id = 'breadcrumb-styles';
      style.textContent = `
        .breadcrumb-nav {
          padding: 1rem 0 0;
          position: relative;
          z-index: 2;
        }
        .breadcrumb {
          list-style: none;
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          align-items: center;
          font-size: 0.85rem;
          color: var(--c-muted, #9aa7c2);
        }
        .breadcrumb li {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }
        .breadcrumb li:not(:last-child)::after {
          content: '›';
          color: var(--c-muted, #9aa7c2);
        }
        .breadcrumb a {
          color: var(--c-accent, #ffd400);
          text-decoration: none;
        }
        .breadcrumb a:hover {
          color: var(--c-primary, #ff3b6b);
        }
      `;
      document.head.appendChild(style);
    }
  },

  // Add Local Business structured data
  addLocalBusinessSchema() {
    if (document.getElementById('local-business-schema')) return;
    
    const schema = {
      "@context": "https://schema.org",
      "@type": "SportsActivityLocation",
      "name": "Gen Z Volleyball Malawi",
      "description": "Under-25 volleyball community in Malawi. Training, live streams, registration, leaderboard, and more.",
      "url": "https://michaelkanjodo-hub.github.io/GZVBmalawi/",
      "logo": "https://michaelkanjodo-hub.github.io/GZVBmalawi/favicon.svg",
      "image": "https://michaelkanjodo-hub.github.io/GZVBmalawi/og-image.html",
      "telephone": "0888 58 96 92",
      "email": "volleyballyathu@gmail.com",
      "address": {
        "@type": "PostalAddress",
        "addressLocality": "Lilongwe",
        "addressRegion": "Central Region",
        "addressCountry": "MW"
      },
      "geo": {
        "@type": "GeoCoordinates",
        "latitude": "-13.9626",
        "longitude": "33.7741"
      },
      "openingHoursSpecification": {
        "@type": "OpeningHoursSpecification",
        "dayOfWeek": [
          "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"
        ],
        "opens": "08:00",
        "closes": "20:00"
      },
      "sameAs": [
        "https://facebook.com/genzvolleyballmalawi",
        "https://instagram.com/genzvolleyballmalawi",
        "https://tiktok.com/@genzvolleyballmalawi"
      ],
      "sport": "Volleyball",
      "areaServed": {
        "@type": "Country",
        "name": "Malawi"
      },
      "audience": {
        "@type": "PeopleAudience",
        "suggestedMinAge": 13,
        "suggestedMaxAge": 25
      }
    };

    const script = document.createElement('script');
    script.id = 'local-business-schema';
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(schema);
    document.head.appendChild(script);
  },

  // Add internal links between pages
  addInternalLinks() {
    const footer = document.querySelector('footer');
    if (!footer) return;

    // Add related pages section before footer
    const related = document.createElement('section');
    related.className = 'related-pages';
    related.innerHTML = `
      <div class="container">
        <h3 style="font-size:1rem; color:var(--c-accent,#ffd400); margin-bottom:1rem;">📌 Explore More</h3>
        <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
          <a href="index.html" class="btn btn-sm btn-ghost">🏠 Home</a>
          <a href="training.html" class="btn btn-sm btn-ghost">💪 Training</a>
          <a href="live.html" class="btn btn-sm btn-ghost">📡 Live</a>
          <a href="videos.html" class="btn btn-sm btn-ghost">🎬 Videos</a>
          <a href="teams.html" class="btn btn-sm btn-ghost">👥 Teams</a>
          <a href="leaderboard.html" class="btn btn-sm btn-ghost">🏆 Leaderboard</a>
          <a href="matches.html" class="btn btn-sm btn-ghost">📅 Matches</a>
          <a href="register.html" class="btn btn-sm btn-ghost">📝 Register</a>
          <a href="donate.html" class="btn btn-sm btn-ghost">💛 Donate</a>
        </div>
      </div>
    `;
    footer.parentNode.insertBefore(related, footer);
  },

  // Fix missing alt text on images
  fixImageAltText() {
    document.querySelectorAll('img:not([alt])').forEach(img => {
      const src = img.src || '';
      const parent = img.closest('.highlight-card, .video-card, .card');
      const title = parent?.querySelector('h4, h3')?.textContent || '';
      img.alt = title || 'Volleyball image';
    });
  },

  // Remove placeholder texts
  removePlaceholderTexts() {
    const placeholders = [
      'Lorem ipsum',
      'placeholder',
      'coming soon',
      'under construction',
      'TODO',
      'FIXME'
    ];
    
    document.querySelectorAll('p, span, div, h1, h2, h3, h4, h5, h6').forEach(el => {
      const text = el.textContent.trim();
      placeholders.forEach(placeholder => {
        if (text.toLowerCase().includes(placeholder.toLowerCase()) && text.length < 100) {
          // Replace with meaningful content
          if (text.includes('Lorem ipsum')) {
            el.textContent = 'Welcome to Gen Z Volleyball Malawi!';
          }
        }
      });
    });
  },

  // Add skip navigation link
  addSkipNavigation() {
    if (document.querySelector('.skip-link')) return;
    
    const skip = document.createElement('a');
    skip.className = 'skip-link';
    skip.href = '#main';
    skip.textContent = 'Skip to main content';
    document.body.insertBefore(skip, document.body.firstChild);
  },

  // Fix common console errors
  fixConsoleErrors() {
    // Prevent errors from missing elements
    const originalGetElementById = document.getElementById.bind(document);
    document.getElementById = function(id) {
      const el = originalGetElementById(id);
      if (!el) {
        console.debug(`[SEO] Element #${id} not found (non-critical)`);
      }
      return el;
    };
  }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => SEO.init());
} else {
  SEO.init();
}

window.SEO = SEO;

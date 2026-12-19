// Newsletter subscription form handler
// Intercepts form submissions to use native /api/subscribe endpoint
// Falls back to Mailchimp if the native endpoint returns 503 (disabled)

(function() {
  'use strict';

  const SUBSCRIBE_ENDPOINT = '/api/subscribe';
  
  // Find all newsletter signup forms
  function initForms() {
    const forms = document.querySelectorAll('form[data-newsletter-form]');
    forms.forEach(initForm);
  }

  function initForm(form) {
    // Create status message container if not exists
    let statusEl = form.querySelector('.newsletter-status');
    if (!statusEl) {
      statusEl = document.createElement('div');
      statusEl.className = 'newsletter-status';
      statusEl.style.cssText = 'margin-top:10px;padding:10px;border-radius:4px;display:none;';
      form.appendChild(statusEl);
    }

    form.addEventListener('submit', async function(e) {
      e.preventDefault();

      const emailInput = form.querySelector('input[type="email"]');
      const submitBtn = form.querySelector('button[type="submit"]');
      const email = emailInput?.value?.trim();

      if (!email) {
        showStatus(statusEl, 'Please enter your email address.', 'error');
        return;
      }

      // Disable form while submitting
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Subscribing...';
      }

      try {
        const formData = new FormData(form);
        const data = {
          email: email,
          first_name: formData.get('FNAME') || formData.get('first_name') || '',
        };

        const response = await fetch(SUBSCRIBE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });

        const result = await response.json();

        if (response.status === 503 && result.fallback) {
          // Newsletter system disabled, fall back to Mailchimp
          // Count once here; native form.submit() does not re-fire submit listeners
          if (typeof window.trackClick === 'function') {
            window.trackClick('newsletter_signup');
          }
          form.removeEventListener('submit', arguments.callee);
          form.submit();
          return;
        }

        if (!response.ok) {
          showStatus(statusEl, result.error || 'Something went wrong. Please try again.', 'error');
          return;
        }

        // Success!
        showStatus(statusEl, result.message || 'Thanks for subscribing! Check your email to confirm.', 'success');
        emailInput.value = '';

        // Track once per successful signup (not on form submit / failed attempts)
        if (typeof window.trackClick === 'function') {
          window.trackClick('newsletter_signup');
        }

      } catch (err) {
        // Network error - fall back to Mailchimp
        console.error('Newsletter subscribe error:', err);
        form.submit();
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Subscribe';
        }
      }
    });
  }

  function showStatus(el, message, type) {
    el.textContent = message;
    el.style.display = 'block';
    
    if (type === 'success') {
      el.style.background = '#d4edda';
      el.style.color = '#155724';
      el.style.border = '1px solid #c3e6cb';
    } else {
      el.style.background = '#f8d7da';
      el.style.color = '#721c24';
      el.style.border = '1px solid #f5c6cb';
    }

    // Auto-hide after 10 seconds for success
    if (type === 'success') {
      setTimeout(() => {
        el.style.display = 'none';
      }, 10000);
    }
  }

  // Initialize on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initForms);
  } else {
    initForms();
  }
})();

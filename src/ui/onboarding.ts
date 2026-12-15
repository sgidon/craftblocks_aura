import { trackEvent } from '../analytics/gtm';
import { detectLocale, Locale, MESSAGES, Messages } from '../i18n/messages';

export interface OnboardingCallbacks {
  onStartAr: () => Promise<void>;
  onInstallApp?: () => Promise<void>;
}

/**
 * 2D Onboarding carousel shown on initial URL access.
 * Displays 4 illustrated guide slides with left/right buttons, touch swipe,
 * language auto-detection (JA / EN), and the Start AR button below.
 */
export class OnboardingUI {
  private locale: Locale;
  private currentIndex = 0;
  private touchStartX: number | null = null;
  private arSupported = false;

  private readonly root: HTMLElement;
  private readonly slideImg: HTMLImageElement;
  private readonly slideTitle: HTMLElement;
  private readonly slideDesc: HTMLElement;
  private readonly dotsContainer: HTMLElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly startArBtn: HTMLButtonElement;
  private readonly statusText: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly installBtn: HTMLButtonElement;
  private readonly slideStage: HTMLElement;

  constructor(
    root: HTMLElement,
    private readonly callbacks: OnboardingCallbacks,
  ) {
    this.root = root;
    this.locale = detectLocale();

    this.slideImg = root.querySelector<HTMLImageElement>('#guide-image')!;
    this.slideTitle = root.querySelector<HTMLElement>('#guide-title')!;
    this.slideDesc = root.querySelector<HTMLElement>('#guide-description')!;
    this.dotsContainer = root.querySelector<HTMLElement>('#guide-dots')!;
    this.prevBtn = root.querySelector<HTMLButtonElement>('#btn-prev')!;
    this.nextBtn = root.querySelector<HTMLButtonElement>('#btn-next')!;
    this.startArBtn = root.querySelector<HTMLButtonElement>('#btn-start-ar')!;
    this.statusText = root.querySelector<HTMLElement>('#ar-status-text')!;
    this.subtitleEl = root.querySelector<HTMLElement>('#app-subtitle')!;
    this.langBtn = root.querySelector<HTMLButtonElement>('#btn-lang-toggle')!;
    this.installBtn = root.querySelector<HTMLButtonElement>('#btn-install-app')!;
    this.slideStage = root.querySelector<HTMLElement>('#guide-stage')!;

    this.bindEvents();
    this.preloadSlides();
    this.render();
  }

  private preloadSlides(): void {
    if (typeof Image === 'undefined') return;
    for (const slide of this.getMessages().slides) {
      const img = new Image();
      img.src = slide.image;
      void img.decode?.().catch(() => {});
    }
  }

  getLocale(): Locale {
    return this.locale;
  }

  getMessages(): Messages {
    return MESSAGES[this.locale];
  }

  setArSupported(supported: boolean): void {
    this.arSupported = supported;
    this.renderStatus();
  }

  setInstallAvailable(available: boolean): void {
    this.installBtn.classList.toggle('hidden', !available);
  }

  show(): void {
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  private bindEvents(): void {
    this.prevBtn.addEventListener('click', () => this.goTo(this.currentIndex - 1));
    this.nextBtn.addEventListener('click', () => this.goTo(this.currentIndex + 1));

    this.langBtn.addEventListener('click', () => {
      this.locale = this.locale === 'ja' ? 'en' : 'ja';
      this.render();
    });

    this.installBtn.addEventListener('click', async () => {
      trackEvent('pwa_install_click', { locale: this.locale });
      await this.callbacks.onInstallApp?.();
    });

    this.startArBtn.addEventListener('click', async () => {
      this.statusText.textContent = '';
      this.startArBtn.disabled = true;
      trackEvent('ar_start_click', { locale: this.locale });
      try {
        await this.callbacks.onStartAr();
        trackEvent('ar_session_start', { locale: this.locale });
      } catch (err) {
        console.error('Failed to start AR session:', err);
        trackEvent('ar_session_error', { locale: this.locale });
        this.statusText.textContent = this.getMessages().arSessionError;
      } finally {
        this.startArBtn.disabled = false;
      }
    });

    // Touch swipe support on the slide stage
    this.slideStage.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) {
          this.touchStartX = e.touches[0].clientX;
        }
      },
      { passive: true },
    );

    this.slideStage.addEventListener(
      'touchend',
      (e) => {
        if (this.touchStartX === null || e.changedTouches.length === 0) return;
        const dx = e.changedTouches[0].clientX - this.touchStartX;
        this.touchStartX = null;
        if (Math.abs(dx) > 40) {
          this.goTo(dx < 0 ? this.currentIndex + 1 : this.currentIndex - 1);
        }
      },
      { passive: true },
    );
  }

  private goTo(index: number): void {
    const count = this.getMessages().slides.length;
    this.currentIndex = (index + count) % count;
    this.renderSlide();
  }

  private render(): void {
    const msg = this.getMessages();
    document.documentElement.lang = this.locale;
    this.subtitleEl.textContent = msg.subtitle;
    this.prevBtn.setAttribute('aria-label', msg.prevSlide);
    this.nextBtn.setAttribute('aria-label', msg.nextSlide);
    this.startArBtn.textContent = msg.startAr;
    this.langBtn.textContent = this.locale === 'ja' ? 'EN' : '日本語';
    this.installBtn.textContent = msg.installApp;
    this.renderSlide();
    this.renderStatus();
  }

  private renderSlide(): void {
    const slides = this.getMessages().slides;
    const slide = slides[this.currentIndex];
    this.slideImg.src = slide.image;
    this.slideImg.alt = slide.title;
    this.slideTitle.textContent = slide.title;
    this.slideDesc.textContent = slide.description;

    // Rebuild dots
    this.dotsContainer.innerHTML = '';
    slides.forEach((_s, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = idx === this.currentIndex ? 'dot active' : 'dot';
      dot.setAttribute('aria-label', `Slide ${idx + 1}`);
      dot.addEventListener('click', () => this.goTo(idx));
      this.dotsContainer.appendChild(dot);
    });
  }

  private renderStatus(): void {
    const msg = this.getMessages();
    if (this.arSupported) {
      this.startArBtn.disabled = false;
      this.statusText.textContent = '';
    } else {
      this.startArBtn.disabled = true;
      this.statusText.textContent = msg.arUnsupportedHint;
    }
  }
}

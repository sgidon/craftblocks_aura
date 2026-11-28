import './styles/main.css';
import { OnboardingUI } from './ui/onboarding';
import { XRApp } from './xr/xrApp';

const canvasContainer = document.getElementById('xr-canvas-container')!;
const onboardingEl = document.getElementById('onboarding')!;
const desktopHudEl = document.getElementById('desktop-hud')!;
const desktopHudHintEl = document.getElementById('desktop-hud-hint')!;
const exitPreviewBtn = document.getElementById('btn-exit-preview')!;

let onboarding: OnboardingUI;

const app = new XRApp(canvasContainer, {
  onSessionStart: (mode) => {
    onboarding.hide();
    if (mode === 'desktop') {
      updateDesktopHudText(false);
      desktopHudEl.classList.remove('hidden');
    } else {
      desktopHudEl.classList.add('hidden');
    }
  },
  onSessionEnd: () => {
    desktopHudEl.classList.add('hidden');
    onboarding.show();
  },
  onPaletteToggle: (isOpen) => {
    updateDesktopHudText(isOpen);
  },
});

onboarding = new OnboardingUI(onboardingEl, {
  onStartAr: async () => {
    await app.startArSession();
  },
  onStartDesktopPreview: () => {
    app.startDesktopPreview();
  },
  onLocaleChange: () => {
    updateDesktopHudText(false);
  },
});

function updateDesktopHudText(paletteOpen: boolean): void {
  const msg = onboarding.getMessages();
  desktopHudHintEl.textContent = paletteOpen
    ? msg.paletteOpenHint
    : msg.desktopControlsHint;
  exitPreviewBtn.textContent = msg.exitPreview;
}

exitPreviewBtn.addEventListener('click', () => {
  app.stop();
});

// Check WebXR immersive-ar availability on load
void app.isImmersiveArSupported().then((supported) => {
  onboarding.setArSupported(supported);
});

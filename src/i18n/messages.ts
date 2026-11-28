export type Locale = 'ja' | 'en';

export interface GuideSlide {
  image: string;
  title: string;
  description: string;
}

export interface Messages {
  appTitle: string;
  subtitle: string;
  slides: GuideSlide[];
  prevSlide: string;
  nextSlide: string;
  startAr: string;
  startDesktopPreview: string;
  arUnsupportedHint: string;
  arSessionError: string;
  exitPreview: string;
  desktopControlsHint: string;
  paletteOpenHint: string;
}

export const MESSAGES: Record<Locale, Messages> = {
  ja: {
    appTitle: 'CraftBlocks AURA',
    subtitle: 'XREAL AURA / WebXR ブロッククラフト',
    slides: [
      {
        image: './guides/slide-1.jpg',
        title: 'CraftBlocks AURA へようこそ',
        description:
          '目の前の空間にブロックを積み上げて、自由に作品を作れる AR クラフトアプリです。',
      },
      {
        image: './guides/slide-2.jpg',
        title: 'ブロックを置く（右手）',
        description:
          '右手で置きたい場所を狙い、白い枠が表示されたらピンチ（クリック）でブロックを配置できます。',
      },
      {
        image: './guides/slide-3.jpg',
        title: 'ブロックを消す（左手）',
        description:
          '左手でブロックを狙うと赤くハイライトされます。そのままピンチ（クリック）で削除できます。',
      },
      {
        image: './guides/slide-4.jpg',
        title: 'ブロックを変える（手のひらパレット）',
        description:
          '右手のひらを自分に向けると 4×4 パレットが開きます。手を上下左右に動かして選び、ピンチで決定！選択中のブロックは右手の甲に表示されます。',
      },
    ],
    prevSlide: '前へ',
    nextSlide: '次へ',
    startAr: 'はじめる（AR）',
    startDesktopPreview: 'PC プレビューで試す',
    arUnsupportedHint:
      'このブラウザは WebXR（immersive-ar）に対応していません。XREAL AURA の Chrome で開くか、PC プレビューでお試しください。',
    arSessionError:
      'AR セッションを開始できませんでした。カメラ・ハンドトラッキング権限を確認してください。',
    exitPreview: '説明画面へ戻る',
    desktopControlsHint:
      '左クリック: 配置 / 右クリック: 削除 / ドラッグ: 視点回転 / P: パレット開閉（矢印で選択・Enterで確定）',
    paletteOpenHint: 'パレット表示中: 矢印キーで選択 / Enter で決定 / Esc または P でキャンセル',
  },
  en: {
    appTitle: 'CraftBlocks AURA',
    subtitle: 'WebXR Block Crafting for XREAL AURA',
    slides: [
      {
        image: './guides/slide-1.jpg',
        title: 'Welcome to CraftBlocks AURA',
        description:
          'Stack blocks right in your physical space and freely build anything you imagine in AR.',
      },
      {
        image: './guides/slide-2.jpg',
        title: 'Place Blocks (Right Hand)',
        description:
          'Aim with your right hand until the white wireframe guide appears, then pinch to place a block.',
      },
      {
        image: './guides/slide-3.jpg',
        title: 'Delete Blocks (Left Hand)',
        description:
          'Aim at a block with your left hand to highlight it in red, then pinch to remove it.',
      },
      {
        image: './guides/slide-4.jpg',
        title: 'Switch Blocks (Palm Palette)',
        description:
          'Face your right palm toward you to open the 4×4 palette. Move your hand to choose and pinch to confirm! The selected block sits on the back of your right hand.',
      },
    ],
    prevSlide: 'Previous',
    nextSlide: 'Next',
    startAr: 'Start AR',
    startDesktopPreview: 'Try Desktop Preview',
    arUnsupportedHint:
      'WebXR (immersive-ar) is not supported in this browser. Open this URL in Chrome on XREAL AURA, or try Desktop Preview.',
    arSessionError:
      'Could not start the AR session. Please check camera and hand-tracking permissions.',
    exitPreview: 'Back to Guide',
    desktopControlsHint:
      'Left Click: Place / Right Click: Delete / Drag: Orbit / P: Toggle Palette (Arrows + Enter)',
    paletteOpenHint: 'Palette Open: Arrow keys to select / Enter to confirm / Esc or P to cancel',
  },
};

/**
 * Detect initial locale from browser language.
 * Uses Japanese when browser language starts with "ja"; otherwise English.
 */
export function detectLocale(lang?: string): Locale {
  const target = (lang ?? (typeof navigator !== 'undefined' ? navigator.language : 'en')).toLowerCase();
  return target.startsWith('ja') ? 'ja' : 'en';
}

declare module "@misty-step/manaburn/field.mjs" {
  export interface FieldHandle {
    setTheme(theme: "light" | "dark", origin?: [number, number] | null): void;
    setForm(form: string, origin?: [number, number] | null): void;
    setAccent(light?: string, dark?: string): void;
    setColors(colors?: {
      canvas?: [string, string];
      ink?: [string, string];
      primary?: [string, string];
      secondary?: [string, string];
      accent?: [string, string];
    }): void;
    tune(next?: {
      cell?: number;
      dot?: number;
      count?: number;
      speed?: number;
      balance?: number;
      calm?: number;
      lens?: number;
      lensReach?: number;
      ripple?: number;
      rippleReach?: number;
    }): void;
    poke(x: number, y: number): void;
    pointer(x: number, y: number): void;
    leave(): void;
    measureCalm(snap?: boolean): void;
    pause(on: boolean): void;
    inspect(): {
      ok: boolean;
      form: string;
      palette: "light" | "dark";
      reduced: boolean;
      paused: boolean;
      width: number;
      height: number;
    };
    destroy(): void;
  }

  export function mountField(
    box: HTMLElement,
    canvas: HTMLCanvasElement,
    theme: "light" | "dark",
    calmBox?: () => Element | Iterable<Element> | null | undefined,
  ): FieldHandle;
}

declare module "@misty-step/manaburn/ambient.mjs" {
  export interface AmbientHandle {
    poke(x: number, y: number): void;
    set(next?: Record<string, number>): void;
    destroy(): void;
  }

  export function mountAmbient(
    canvas: HTMLCanvasElement,
    options?: {
      pitch?: number;
      size?: number;
      rest?: number;
      glow?: number;
      reach?: number;
      push?: number;
      twinkle?: number;
      decay?: number;
      seed?: number;
    },
  ): AmbientHandle;
}

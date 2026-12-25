import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { savePreference } from '@/shared/browser/preferences';
import { Button } from '@/shared/components/ui/button';

export default function ThemeToggle() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const isDark = theme === 'dark';
  const label = isDark ? 'Light theme' : 'Dark theme';

  function toggleTheme(): void {
    const nextTheme = isDark ? 'light' : 'dark';
    document.documentElement.dataset.theme = nextTheme;
    savePreference('theme', nextTheme);
    setTheme(nextTheme);
  }

  return (
    <Button size="icon-sm" variant="ghost" aria-label={label} title={label} onClick={toggleTheme}>
      {isDark ? <Sun /> : <Moon />}
    </Button>
  );
}

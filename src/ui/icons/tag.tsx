import { Icon, type IconProps } from '../icon.tsx';

export function TagIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 11V4a1 1 0 0 1 1-1h7l10 10l-8 8zM7.5 7.5h.01" />
    </Icon>
  );
}

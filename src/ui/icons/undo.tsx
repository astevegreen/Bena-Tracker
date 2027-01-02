import { Icon, type IconProps } from '../icon.tsx';

export function UndoIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" />
    </Icon>
  );
}

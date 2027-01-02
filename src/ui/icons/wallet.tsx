import { Icon, type IconProps } from '../icon.tsx';

export function WalletIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M18 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6M16 14h.01" />
    </Icon>
  );
}

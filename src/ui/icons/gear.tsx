import { Icon, type IconProps } from '../icon.tsx';

export function GearIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM10 3h4l.6 2.600l1.700 1l2.500-.8l2 3.400l-1.900 1.800v2l1.900 1.800l-2 3.400l-2.500-.8l-1.700 1L14 21h-4l-.6-2.600l-1.700-1l-2.500.8l-2-3.400L5.100 13v-2L3.2 9.2l2-3.400l2.500.8l1.700-1z" />
    </Icon>
  );
}

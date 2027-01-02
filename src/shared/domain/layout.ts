// Which widgets sit on which tab. Saved per member; the default is below.

/** A folder name under `src/widgets/`. */
export type WidgetId = string;

export interface LayoutWidget {
  id: WidgetId;
  hidden?: boolean;
}

export interface LayoutTab {
  /** Stable: it is the tab's address. */
  id: string;
  label: string;
  widgets: LayoutWidget[];
}

/** An id that no installed widget has is skipped, so a layout may name one that isn't built yet. */
export interface LayoutConfig {
  tabs: LayoutTab[];
}

const tab = (id: string, label: string, ...widgets: WidgetId[]): LayoutTab => ({
  id,
  label,
  widgets: widgets.map((w) => ({ id: w })),
});

export const DEFAULT_LAYOUT: LayoutConfig = {
  tabs: [
    tab('today', 'Today', 'summary_strip', 'expiring_soon', 'which_card'),
    tab(
      'credits',
      'Credits',
      'monthly_credits',
      'periodic_credits',
      'annual_credits',
      'vouchers_wallet',
    ),
    tab('offers', 'Offers', 'targeted_offers'),
    tab('dining', 'Dining', 'dining_directory'),
    tab('perks', 'Perks', 'perks_directory', 'eligibility_milestones'),
  ],
};

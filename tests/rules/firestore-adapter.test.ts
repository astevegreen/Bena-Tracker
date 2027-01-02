// The contract that every adapter keeps, here as signed-in members and through the real rules.
import { describeRepositoryContract } from '../data/repository-contract.ts';
import { openHousehold } from './firestore-adapter-harness.ts';

describeRepositoryContract('firestore', {
  async create(seed, memberId, clock) {
    const household = await openHousehold(seed);
    const { repository } = await household.device(memberId, clock);
    return {
      repository,
      asMember: async (other) => (await household.device(other, clock)).repository,
      destroy: () => household.destroy(),
    };
  },
});

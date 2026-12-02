// Turns activity entries (F13) into words, shared by the feed and the toast.
export const KIND_STYLE = {
  added: { badge: 'Added', bg: '#B7FF00', fg: '#2B4200' },
  edited: { badge: 'Edited', bg: '#D4FDFF', fg: '#005A60' },
  used: { badge: 'Used up', bg: '#FF9F0A', fg: '#241400' },
  removed: { badge: 'Removed', bg: '#E8002D', fg: '#FFFFFF' },
  people: { badge: 'People', bg: '#F3E1FF', fg: '#5B1F8A' }
};

export function describe(e, uid) {
  const who = e.actorId === uid ? 'You' : (e.actorName || 'Someone').split(' ')[0];
  const target = e.targetId === uid ? 'you' : e.targetName || 'a member';
  // "Eggs, 12" / "Milk, 500 ml" like the Activity mockup.
  const item = e.itemName ? (e.quantity ? `${e.itemName}, ${e.quantity}` : e.itemName) : 'an item';
  switch (e.type) {
    case 'kitchen-created': return { who, verb: 'created the kitchen', kind: 'people' };
    case 'member-joined': return { who, verb: 'joined the kitchen', kind: 'people' };
    case 'member-left': return { who, verb: 'left the kitchen', kind: 'people' };
    case 'member-removed': return { who, verb: 'removed', item: target, kind: 'people' };
    case 'owner-changed': return { who, verb: 'handed the kitchen over to', item: target, kind: 'people' };
    case 'item-added': return { who, verb: 'added', item, where: e.location, kind: 'added' };
    case 'item-edited': return { who, verb: 'changed', item, where: e.location, kind: 'edited' };
    case 'item-consumed': return { who, verb: 'used up', item, where: e.location, kind: 'used' };
    case 'item-wasted': return { who, verb: 'threw out', item, where: e.location, kind: 'removed' };
    case 'item-removed': return { who, verb: 'removed', item, where: e.location, kind: 'removed' };
    case 'item-restored': return { who, verb: 'brought back', item, where: e.location, kind: 'added' };
    default: return { who, verb: 'updated the kitchen', kind: 'edited' };
  }
}

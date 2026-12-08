# Two cartridge sockets, mailboxes and DMA between cards

The program in socket 0 writes the card RAM and mailbox of both sockets, then
copies four words by DMA0 from its own ROM to the RAM of the card in socket 1.
It masks interrupts and polls status.

Manual: [Example: copying between cartridges](../../docs/book3/cartridge.md#sec-cartridge-two-card-programming-example)

- `cartridge_manual`: the bootable socket 0 card (ROM, 256 bytes RAM, mailbox).
- `../cartridge_manual_data`: the socket 1 card (256 bytes RAM and a mailbox;
  no ROM and no program). It consists of a manifest only.

Build both carts. Guest test:
`tests/carts/cartridge_manual/cartridge_manual_assert.lua`, run with
`--slot1 dist/cartridge_manual_data.debug.rom` on a fresh machine; card RAM is
retained across a warm reset. See [Building and running a cart](../README.md).

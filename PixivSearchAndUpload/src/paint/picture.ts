import {parsePixivImage} from '../pixiv-url';
import type {Tile} from '../scan/tile';

/**
 * Keeps what the script puts on a desktop artwork page fitted to the
 * pictures: each cell is a box of the figure's width, and a picture
 * narrower than it sits in its middle, sized by pixiv to the window. A
 * cell and its picture are watched for a change of size, and `fit` is
 * called with both then, and once when the watch starts.
 */
export class PictureWatch {
  private readonly fit: (cell: HTMLElement, picture: HTMLElement) => void;
  /** The picture of each cell watched. */
  private readonly pictures = new Map<HTMLElement, HTMLElement>();
  /** The cell of each element watched: the cell itself, and its picture. */
  private readonly watched = new Map<Element, HTMLElement>();
  private resized: ResizeObserver | null = null;

  constructor(fit: (cell: HTMLElement, picture: HTMLElement) => void) {
    this.fit = fit;
  }

  /**
   * Watches the picture of a tile of the artwork page ('main' or 'page'):
   * the image in its cell that names its artwork. Other tiles are left
   * alone.
   */
  keep(tile: Tile): void {
    if (tile.kind !== 'main' && tile.kind !== 'page') {
      return;
    }
    const picture = Array.from(
      tile.cell.querySelectorAll<HTMLElement>('img'),
    ).find(
      img =>
        parsePixivImage(img.getAttribute('src') ?? '')?.artworkId ===
        tile.artworkId,
    );
    if (picture === this.pictures.get(tile.cell)) {
      return;
    }
    this.letGo(tile.cell);
    if (picture === undefined) {
      return;
    }
    this.pictures.set(tile.cell, picture);
    this.watched.set(tile.cell, tile.cell);
    this.watched.set(picture, tile.cell);
    this.resized ??= new ResizeObserver(entries => {
      for (const {target} of entries) {
        const cell = this.watched.get(target);
        const kept = cell === undefined ? undefined : this.pictures.get(cell);
        if (cell !== undefined && kept !== undefined) {
          this.fit(cell, kept);
        }
      }
    });
    this.resized.observe(tile.cell);
    this.resized.observe(picture);
    this.fit(tile.cell, picture);
  }

  /** Stops watching a cell and its picture. */
  letGo(cell: HTMLElement): void {
    const picture = this.pictures.get(cell);
    if (picture !== undefined) {
      this.resized?.unobserve(cell);
      this.resized?.unobserve(picture);
      this.watched.delete(cell);
      this.watched.delete(picture);
      this.pictures.delete(cell);
    }
  }
}

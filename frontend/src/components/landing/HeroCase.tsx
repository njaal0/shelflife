import { DAILY_MINUTES, EXAMPLE_WORDS_PER_MINUTE, exampleDays, MIDDLEMARCH } from './examples'
import { Spine, type SpineData } from './Spine'

/* Each row holds more books than most windows show; the case is cut off by the window's edge. */
const TOP_ROW: SpineData[] = [
  ['Jane Eyre', 'Brontë', 54, 296, 'inkblue'],
  ['Villette', 'Brontë', 50, 288, 'inkblue'],
  ['Great Expectations', 'Dickens', 62, 318, 'oxblood'],
  ['Bleak House', 'Dickens', 74, 318, 'oxblood'],
  ['Walden', 'Thoreau', 42, 270, 'moss'],
  ['The Moonstone', 'Collins', 58, 304, 'tobacco'],
  ['Dracula', 'Stoker', 54, 292, 'aubergine'],
  ['The Odyssey', 'Homer', 64, 312, 'bottle'],
  ['The Iliad', 'Homer', 68, 312, 'bottle'],
  ['Cranford', 'Gaskell', 40, 274, 'tobacco'],
  ['Moby-Dick', 'Melville', 72, 320, 'inkblue'],
  ['Kidnapped', 'Stevenson', 44, 280, 'moss'],
  ['Treasure Island', 'Stevenson', 48, 286, 'moss'],
  ['Vanity Fair', 'Thackeray', 76, 310, 'oxblood'],
  ['Candide', 'Voltaire', 38, 266, 'bottle'],
  ['Don Quixote', 'Cervantes', 80, 322, 'tobacco'],
  ['Ivanhoe', 'Scott', 60, 300, 'aubergine'],
  ['The Jungle Book', 'Kipling', 46, 284, 'moss'],
  ['Dead Souls', 'Gogol', 56, 298, 'inkblue'],
  ['Germinal', 'Zola', 62, 308, 'oxblood'],
  ['Anna Karenina', 'Tolstoy', 78, 320, 'bottle'],
  ['War and Peace', 'Tolstoy', 92, 324, 'bottle'],
  ['Emma', 'Austen', 54, 290, 'moss'],
]
const MIDDLE_ROW_START: SpineData[] = [['Silas Marner', 'Eliot', 44, 284, 'moss']]
const SELECTED: SpineData = ['Middlemarch', 'Eliot', 78, 322, 'moss']
const MIDDLE_ROW_END: SpineData[] = [
  ['Persuasion', 'Austen', 46, 286, 'oxblood'],
  ['Mansfield Park', 'Austen', 58, 300, 'oxblood'],
  ['Little Women', 'Alcott', 64, 312, 'tobacco'],
  ['Frankenstein', 'Shelley', 48, 290, 'inkblue'],
  ['The Woman in White', 'Collins', 70, 318, 'tobacco'],
  ['The Time Machine', 'Wells', 40, 278, 'bottle'],
  ['Les Misérables', 'Hugo', 88, 322, 'aubergine'],
  ['Hard Times', 'Dickens', 48, 288, 'oxblood'],
  ['Ulysses', 'Joyce', 78, 314, 'inkblue'],
  ['Dubliners', 'Joyce', 44, 280, 'inkblue'],
  ['Madame Bovary', 'Flaubert', 56, 302, 'tobacco'],
  ['Meditations', 'Aurelius', 40, 270, 'bottle'],
  ['Oliver Twist', 'Dickens', 60, 308, 'oxblood'],
  ['Black Beauty', 'Sewell', 44, 278, 'aubergine'],
]
const BOTTOM_ROW: SpineData[] = [
  ['North and South', 'Gaskell', 62, 312, 'tobacco'],
  ['Wives and Daughters', 'Gaskell', 74, 318, 'tobacco'],
  ['Kim', 'Kipling', 46, 286, 'bottle'],
  ['The Aeneid', 'Virgil', 60, 306, 'inkblue'],
  ['Utopia', 'More', 38, 272, 'aubergine'],
  ['David Copperfield', 'Dickens', 82, 320, 'oxblood'],
  ['Shirley', 'Brontë', 58, 300, 'inkblue'],
  ['Lorna Doone', 'Blackmore', 66, 310, 'moss'],
  ['Evelina', 'Burney', 48, 288, 'bottle'],
  ['Tom Jones', 'Fielding', 76, 318, 'aubergine'],
  ['Pamela', 'Richardson', 54, 294, 'tobacco'],
  ['The Prince', 'Machiavelli', 40, 276, 'oxblood'],
  ['Nostromo', 'Conrad', 62, 308, 'inkblue'],
  ['Lord Jim', 'Conrad', 56, 298, 'inkblue'],
  ['Ethan Frome', 'Wharton', 50, 290, 'moss'],
  ['The Republic', 'Plato', 64, 314, 'bottle'],
  ['Confessions', 'Augustine', 52, 292, 'oxblood'],
  ['Eugene Onegin', 'Pushkin', 46, 284, 'aubergine'],
  ['Fathers and Sons', 'Turgenev', 48, 290, 'tobacco'],
  ['The Idiot', 'Dostoevsky', 78, 320, 'moss'],
]

const CARD_WIDTH = 300
/** How far along the shelf, in px, the light has all but gone. */
const LIGHT_REACH = 1100

function placed(books: SpineData[], start = 0) {
  let x = start
  return books.map((book) => {
    const far = Math.min(1, x / LIGHT_REACH)
    x += book[2]
    return <Spine key={book[0]} book={book} far={far} />
  })
}

/** The app's bookcase, close up, with one book's estimate open. Everything but the estimate is decoration. */
export function HeroCase() {
  return (
    <div className="landing-case landing-hero-case">
      <div className="landing-row" aria-hidden="true">
        {placed(TOP_ROW)}
      </div>
      <div className="landing-row landing-row-selected">
        <div className="landing-books landing-books-before" aria-hidden="true">
          {placed(MIDDLE_ROW_START)}
        </div>
        <div className="landing-books" aria-hidden="true">
          <Spine book={SELECTED} selected />
        </div>
        <div className="landing-estimate-card">
          <p className="landing-estimate-title">{MIDDLEMARCH.title}</p>
          <p className="landing-estimate-by">
            {MIDDLEMARCH.author}, {MIDDLEMARCH.pages} pages
          </p>
          <p className="landing-estimate-days">
            <strong>{exampleDays(MIDDLEMARCH)} days</strong> at {DAILY_MINUTES} minutes a day
          </p>
          <p className="landing-estimate-basis">Example reader: {EXAMPLE_WORDS_PER_MINUTE} words a minute</p>
        </div>
        <div className="landing-books" aria-hidden="true">
          {placed(MIDDLE_ROW_END, 122 + CARD_WIDTH)}
        </div>
      </div>
      <div className="landing-row" aria-hidden="true">
        {placed(BOTTOM_ROW)}
      </div>
    </div>
  )
}

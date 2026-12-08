import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Theme} from '@astryxdesign/core/theme';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Heading, Text} from '@astryxdesign/core/Text';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import {themes} from '../astryx-themes.js';
import edition from '../server/seed/edition.json';
import {reviewedImage} from '../web/shared/image-credits.js';
import './chocolate.css';

const [lead, ...stories] = edition;

function Story({story, featured = false}) {
  const image = reviewedImage(story.image);
  return (
    <article className={featured ? 'lead-story' : 'story-row'}>
      {image && <figure>
        <img src={image.url} alt={story.caption || image.title} loading={featured ? 'eager' : 'lazy'} />
        <figcaption>{image.credit} · <a href={image.source}>{image.sourceLabel || image.title}</a>
          {image.termsUrl && <> · <a href={image.termsUrl}>{image.terms}</a></>}
          {image.change && <> · {image.change}</>}
        </figcaption>
      </figure>}
      <VStack gap={2} align="start">
        <Text size="sm">{story.section} · {story.location}</Text>
        <Heading level={featured ? 1 : 3}>{story.title}</Heading>
        {featured && <Text>{story.summary}</Text>}
        <Button href={'/story/' + story.id} label="Read story" variant={featured ? 'primary' : 'secondary'} />
      </VStack>
    </article>
  );
}

function Preview() {
  const [mode, setMode] = useState('light');
  return (
    <Theme theme={themes.chocolate} mode={mode}>
      <main className="chocolate-edition">
        <VStack gap={6}>
          <header>
            <HStack align="center" justify="between" wrap="wrap">
              <a className="masthead" href="/">Khabar</a>
              <Button label={mode === 'light' ? 'Dark mode' : 'Light mode'}
                onClick={() => setMode(mode === 'light' ? 'dark' : 'light')} />
            </HStack>
          </header>
          <Divider />
          <Story story={lead} featured />
          <Divider />
          <section aria-labelledby="edition-title">
            <VStack gap={4}>
              <h2 id="edition-title">From the edition</h2>
              {stories.slice(0, 4).map(story => <Story key={story.id} story={story} />)}
            </VStack>
          </section>
        </VStack>
      </main>
    </Theme>
  );
}

createRoot(document.getElementById('preview')).render(<Preview />);

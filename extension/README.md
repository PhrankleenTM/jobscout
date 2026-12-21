# Job Scout clipper

A small Chrome extension (Manifest V3) that saves the job you are looking at into Job Scout.

## Install

1. In Job Scout, open **Settings → Account → Browser extension** and create a token. Copy it once.
2. Open `chrome://extensions`, turn on **Developer mode**, and choose **Load unpacked**.
3. Pick this `extension` folder.
4. Open the extension, expand **Extension settings**, paste the token, and save once.

## Use

Open any job advert and click the extension. Check the title, company and description, then **Save to Job Scout**. The job appears in the Jobs tab for review.

The API address defaults to the deployed API. Change it in the extension settings when running against a local or staging API.

The token is stored in `chrome.storage.local` and can be revoked at any time from Job Scout settings.

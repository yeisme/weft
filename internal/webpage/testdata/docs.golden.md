# Installing the CLI

The CLI ships as **one binary**. It needs no runtime and keeps its data in `~/.plainbook`.

## Requirements

| System | Minimum | Notes |
| --- | --- | --- |
| macOS | 13 | Apple silicon and Intel |
| Linux | kernel 5.4 | static build \| glibc not needed |
| Windows | 10 |  |

## Install

Run the script, then check the version:

```bash
curl -fsSL https://get.plainbook.example | sh
plainbook version
```

**Note**: the script never asks for root.

### Configure

Settings live in a YAML file:

```yaml
# ~/.plainbook/config.yaml
notebooks:
  - name: research
    path: ~/Notes/research
      # deeper indentation stays
sync: false
```

### Options

- **`--home`**: Where the data is kept.
- **`--quiet`**: Print errors only.

3. Open a notebook:

   ```
   plainbook open research
   ```
4. Add a page.
   - Text works.
   - So do pictures.
     - PNG and JPEG

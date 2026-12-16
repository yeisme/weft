class Weft < Formula
  desc "Local-first AI creator inspiration, prototype & sharing workbench (CLI + Studio)"
  homepage "https://github.com/yeisme/weft"
  license "MIT"
  version "0.0.0-template"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_darwin_arm64.tar.gz"
      sha256 "REPLACE_WITH_DARWIN_ARM64_SHA256"
    else
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_darwin_amd64.tar.gz"
      sha256 "REPLACE_WITH_DARWIN_AMD64_SHA256"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_linux_arm64.tar.gz"
      sha256 "REPLACE_WITH_LINUX_ARM64_SHA256"
    else
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_linux_amd64.tar.gz"
      sha256 "REPLACE_WITH_LINUX_AMD64_SHA256"
    end
  end

  def install
    bin.install "weft"
  end

  test do
    assert_match "weft", shell_output("#{bin}/weft version")
  end
end

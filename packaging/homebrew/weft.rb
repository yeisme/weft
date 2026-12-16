class Weft < Formula
  desc "Local-first AI creator inspiration, prototype & sharing workbench (CLI + Studio)"
  homepage "https://github.com/yeisme/weft"
  license "MIT"
  version "0.1.0"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_darwin_arm64.tar.gz"
      sha256 "32c370d5acd7831a84536542403c38b0653305cc7b35790b33ec192f7fbd1eec"
    else
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_darwin_amd64.tar.gz"
      sha256 "afc127aaddb9aa5a291a58086d5231c8e7ff7fa227ac0dd617f17b18ce0fefab"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_linux_arm64.tar.gz"
      sha256 "a113695e0557b686ea380ff100c0b8a0d00bd564a0ad1d96e23965f52a72cbc7"
    else
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_linux_amd64.tar.gz"
      sha256 "d168c1be088511055a8bb0d5ef092ee520d480597343f9d94f292530f338024d"
    end
  end

  def install
    bin.install "weft"
  end

  test do
    assert_match "weft", shell_output("#{bin}/weft version")
  end
end
